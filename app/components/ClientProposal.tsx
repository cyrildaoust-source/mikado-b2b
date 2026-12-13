import { clientLeadText, type DeliveryEstimate } from "../domain/lead-time";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { liste } from "../lib/liste";
import { Form, useNavigation } from "react-router";
import {
  fiscalTotals,
  FRANCHISE_NOTICE,
  franchiseView,
  lineTotal,
  lineTax,
  money,
  optionsOf,
  paymentSchedule,
  quoteSections,
  services,
  type Line,
  type QuoteState,
  DELIVERY_WISH_NOTE,
  accessLines,
} from "../domain/quote";
import {
  applyChoices,
  initialChoices,
  type Choices,
} from "../domain/proposal";
import { safeLogo, sellerLines, sellerVatLabel, type Seller } from "../domain/seller";
import { SALES_TERMS_URL } from "../domain/legal";
import { safeImage } from "./LegacyQuoteDocument";
import { sized } from "./catalog/image";
import { splitName } from "../domain/person";
import { Champ, useVerification } from "./form/Champ";
import { OrderAddressFields } from "./quote/OrderAddressFields";

const stamp = (iso: string) =>
  new Date(iso).toLocaleString("fr-BE", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Brussels",
  });

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-BE", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Brussels",
  });

/**
 * Prix d'une ligne pour le client : TVAC pour un particulier (pas de numéro de
 * TVA), HTVA pour une entreprise, sans mention pour un bureau en franchise
 * (audit architecte du 12/12/2026).
 */
type PriceMode = "htva" | "tvac" | "franchise";
const PriceModeContext = createContext<PriceMode>("htva");
function Price({ l }: { l: Line }) {
  const mode = useContext(PriceModeContext);
  const tvac = mode === "tvac";
  const total = lineTotal(l) + (tvac ? lineTax(l) : 0);
  const unit = tvac && l.qty > 1 ? Math.round(total / l.qty) : l.price;
  return (
    <span className="cp-price">
      {money(total)}
      <small>
        {[
          l.qty > 1 && `${l.qty} × ${money(unit)}`,
          l.discount > 0 && `remise ${String(l.discount).replace(".", ",")} %`,
          mode === "franchise" ? null : tvac ? "TVAC" : "HTVA",
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
    </span>
  );
}

/** Lot : le nombre de produits, puis chacun avec sa quantité. */
function LotParts({ l }: { l: Line }) {
  if (!l.parts?.length) return null;
  return (
    <>
      <small className="cp-lot">
        Lot de {l.parts.length} produit{l.parts.length > 1 ? "s" : ""}
      </small>
      <span className="cp-parts">
        {l.parts.map((p) => (
          <span key={p.id}>
            {p.qty * l.qty} × {p.name}
          </span>
        ))}
      </span>
    </>
  );
}

/**
 * Vignette d'un produit ; un clic l'agrandit (Cyril, 05/12/2026). Dans une
 * alternative, la vignette est dans le libellé du choix : le clic agrandit
 * sans changer le choix.
 */
function Photo({ l, onZoom }: { l: Line; onZoom: (z: Zoom) => void }) {
  const src = safeImage(l.image);
  if (!src) return null;
  return (
    <button
      type="button"
      className="cp-photo-button"
      aria-label={`Agrandir la photo : ${l.name}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onZoom({ src, name: l.name });
      }}
    >
      <img className="cp-photo" src={sized(src, 200)} alt="" loading="lazy" />
    </button>
  );
}

type Zoom = { src: string; name: string };

/** Photo en grand, par-dessus la page ; Échap, la croix ou un clic à côté ferme. */
function PhotoZoom({ zoom, onClose }: { zoom: Zoom | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (zoom && !d.open) d.showModal();
    if (!zoom && d.open) d.close();
  }, [zoom]);
  return (
    <dialog
      ref={ref}
      className="cp-zoom"
      aria-label={zoom?.name}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {zoom && (
        <figure>
          <img src={sized(zoom.src, 1800)} alt={zoom.name} />
          <figcaption>{zoom.name}</figcaption>
        </figure>
      )}
      <button type="button" className="cp-zoom-close" onClick={onClose}>
        Fermer
      </button>
    </dialog>
  );
}

/**
 * Proposition vue par le client final, pensée pour le téléphone. Le client
 * compare les alternatives et coche les options ; le total suit, calculé comme
 * le devis. Rien n'est envoyé tant que la validation en ligne n'existe pas.
 */
export function ClientProposal({
  state,
  seller,
  number,
  publishedNumber,
  issuedAt,
  expiresAt,
  pdfHref,
  decision = null,
  error,
  feedback = null,
  feedbackError,
  missing = [],
  needsAddress = false,
  errorField,
  confirmTo = null,
  pending = null,
  estimate = null,
}: {
  /** Livraison estimée, calculée par le serveur sur les produits retenus. */
  estimate?: DeliveryEstimate | null;
  /** Constat 23 : adresse masquée où part le lien de confirmation ; null si la proposition n'en a pas. */
  confirmTo?: string | null;
  /** Lien de confirmation envoyé : l'accord attend le clic du client. */
  pending?: { sentTo: string; expiresAt: string } | null;
  /** Conditions essentielles encore à confirmer : accord de principe seulement (constat 29). */
  missing?: string[];
  /** Adresse de livraison absente du devis : demandée avec l'accord (13/12/2026). */
  needsAddress?: boolean;
  /** Champ de l'accord refusé par le serveur : l'erreur s'affiche sous lui. */
  errorField?: string;
  /** Dernier envoi de choix et remarques sans acceptation. */
  feedback?: { name: string; at: string } | null;
  feedbackError?: string;
  /** Décision déjà enregistrée : la page passe en lecture seule. */
  decision?: {
    name: string;
    acceptedAt: string;
    /** Contresignature du vendeur (constat 35). */
    confirmedAt?: string | null;
    choices: Choices;
  } | null;
  error?: string;
  state: QuoteState;
  seller: Seller | null;
  number: string;
  publishedNumber: number;
  issuedAt: string | null;
  expiresAt: string;
  pdfHref: string;
}) {
  const [picked, setChoices] = useState<Choices>(() => initialChoices(state));
  const choices = decision?.choices ?? picked;
  const locked = Boolean(decision);
  const principleOnly = !locked && missing.length > 0;
  const acceptCheck = useVerification(
    error && errorField ? { error, field: errorField } : null,
  );
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  // Quel envoi est en cours : remarques ou acceptation. Les deux boutons sont
  // bloqués pendant l'envoi ; en cas d'échec, la saisie reste en place.
  const sending =
    navigation.state === "submitting"
      ? String(navigation.formData?.get("intent") ?? "")
      : "";
  // Le bouton reste grisé tant que les deux cases ne sont pas cochées.
  const [terms, setTerms] = useState(false);
  const [firm, setFirm] = useState(false);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  // « Pas encore prêt à valider ? » : replié, sauf après un envoi ou une erreur.
  const [feedbackOpen, setFeedbackOpen] = useState(Boolean(feedbackError));
  useEffect(() => {
    if (feedbackError) setFeedbackOpen(true);
  }, [feedbackError]);
  // Sur grand écran, le récapitulatif est une colonne ouverte à droite.
  const summary = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches && summary.current)
      summary.current.open = true;
  }, []);
  // Après l'acceptation, la confirmation est en haut de page : on y remonte,
  // sinon le client reste devant un formulaire disparu, sans retour visible.
  const banner = useRef<HTMLParagraphElement>(null);
  // Constat 23 : le message « vérifiez votre boîte » reçoit le focus à l'envoi.
  const pendingNote = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (pending) pendingNote.current?.focus();
  }, [pending]);
  // Accord tout juste confirmé (page de confirmation) : la coche se dessine.
  // Une visite plus tard la montre déjà tracée.
  const [freshAccord, setFreshAccord] = useState(false);
  useEffect(() => {
    try {
      const key = `mikado-accord:${window.location.pathname}`;
      if (!sessionStorage.getItem(key)) return;
      sessionStorage.removeItem(key);
      setFreshAccord(true);
    } catch {}
  }, []);
  const wasLocked = useRef(locked);
  useEffect(() => {
    if (locked && !wasLocked.current) {
      window.scrollTo({ top: 0 });
      banner.current?.focus({ preventScroll: true });
    }
    wasLocked.current = locked;
  }, [locked]);
  const s = useMemo(() => franchiseView(applyChoices(state, choices)), [state, choices]);
  const f = fiscalTotals(s);
  const schedule = paymentSchedule(s, f.gross);
  const changed =
    !locked && JSON.stringify(choices) !== JSON.stringify(initialChoices(state));
  const from = seller?.name || "Mikado Deco";
  // Audit architecte du 12/12/2026 : après l'accord, le client sait combien
  // verser et où, sans attendre un autre message.
  const firstPayment = decision ? paymentSchedule(s, f.gross)[0] ?? null : null;
  const iban =
    seller?.legal
      ?.map((l) => l.match(/^IBAN ([A-Z0-9 ]+?)(?: · BIC .*)?$/)?.[1])
      .find(Boolean) ?? null;
  const lines = sellerLines(seller);
  const logo = safeLogo(seller?.logo);
  const fixed = services(s).filter((e) => e.selected);
  const delivery = s.extras.find((e) => e.deliveryFee && e.selected);
  const who = [s.firstName, s.lastName].filter(Boolean).join(" ") || s.client;
  // Particulier (pas de numéro de TVA) : contrat à distance, droit de
  // rétractation de 14 jours sauf sur mesure (Code de droit économique, livre VI).
  const consumer = !s.customerVat.trim();
  const priceMode: PriceMode = s.vatFranchise
    ? "franchise"
    : s.customerVat.trim()
      ? "htva"
      : "tvac";
  return (
    <PriceModeContext.Provider value={priceMode}>
    <div className="cp">
      {/* Grand écran : la proposition et son récapitulatif côte à côte ; la
          fin de page (remarque, acceptation) prend toute la largeur (Cyril,
          05/12/2026). */}
      <div className="cp-top">
      <div className="cp-main">
        {decision && (
          <div className="cp-accepted" role="status" tabIndex={-1} ref={banner}>
            <p>
              <svg
                className={`cp-accepted-coche${freshAccord ? " is-nouvelle" : ""}`}
                viewBox="0 0 20 20"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="9" />
                <path d="M6 10.5l2.6 2.6L14 7.6" />
              </svg>
              Proposition acceptée par {decision.name} le{" "}
              {stamp(decision.acceptedAt)} (heure de Bruxelles).{" "}
              {decision.confirmedAt
                ? `${from} a confirmé la commande le ${stamp(decision.confirmedAt)}.`
                : `${from} doit encore confirmer la commande.`}
            </p>
            {firstPayment && (
              <p>
                <strong>Prochaine étape : {firstPayment.label.toLowerCase()}, {money(firstPayment.amount)}{s.vatFranchise ? "" : " TVAC"}.</strong>{" "}
                {iban
                  ? `À verser sur le compte ${iban} de ${from}, avec la référence ${number}, ${decision.confirmedAt ? "dès maintenant" : "dès que la commande est confirmée"}.`
                  : decision.confirmedAt
                    ? `${from} vous indique où le verser.`
                    : `${from} vous indique où le verser en confirmant la commande.`}
              </p>
            )}
            <p>
              <a href={pdfHref} download>
                Télécharger votre exemplaire signé (PDF)
              </a>{" "}
              et le garder : c’est votre reçu.
            </p>
          </div>
        )}
        <header className="cp-head">
          {logo && <img className="cp-logo" src={logo} alt={`Logo de ${from}`} />}
          <p className="cp-from">{from}</p>
          <h1>{s.project}</h1>
          <p className="cp-meta">
            {who && <>Proposition pour {who} · </>}
            {number} · révision {publishedNumber}
            {issuedAt && <> · {longDate(issuedAt)}</>}
          </p>
          <p className="cp-validity">
            Prix garantis jusqu'au {longDate(expiresAt)} à 23 h 59 (heure de Bruxelles).
          </p>
        </header>

        {quoteSections(s).map((section) => (
          <section key={section.id} className="cp-section">
            <h2>{section.title}</h2>
            {section.groups.map((g) => {
              const chosen = g.items.find((i) => i.id === g.selected)!;
              const opts = optionsOf(s, g.id).filter((e) => !e.deliveryFee);
              return (
                <article key={g.id} className="cp-product">
                  {g.items.length > 1 ? (
                    <fieldset className="cp-choices">
                      <legend>
                        {locked
                          ? `Votre choix parmi ${g.items.length} propositions`
                          : `${g.items.length} propositions, choisissez celle qui vous convient`}
                      </legend>
                      {g.items.map((item) => {
                        // Effet du choix sur le total TVAC, livraison au pourcentage
                        // comprise : c'est le montant que le client paie (audit du 07/12/2026).
                        const diff =
                          item.id === g.selected
                            ? 0
                            : fiscalTotals(
                                applyChoices(state, {
                                  ...choices,
                                  groups: { ...choices.groups, [g.id]: item.id },
                                }),
                              ).gross - f.gross;
                        return (
                          <label
                            key={item.id}
                            className={`cp-line cp-choice${item.id === g.selected ? " is-on" : ""}`}
                          >
                            <input
                              type="radio"
                              name={`g-${g.id}`}
                              checked={item.id === g.selected}
                              disabled={locked}
                              onChange={() =>
                                setChoices((c) => ({
                                  ...c,
                                  groups: { ...c.groups, [g.id]: item.id },
                                }))
                              }
                            />
                            <Photo l={item} onZoom={setZoom} />
                            <span className="cp-body">
                              <span className="cp-name">
                                {item.name}
                                <LotParts l={item} />
                                {item.id !== g.selected && diff !== 0 && (
                                  <small>
                                    {diff > 0 ? "+" : "−"}
                                    {money(Math.abs(diff))} TVAC sur votre total
                                  </small>
                                )}
                              </span>
                              <Price l={item} />
                            </span>
                          </label>
                        );
                      })}
                    </fieldset>
                  ) : (
                    <div className="cp-line">
                      <Photo l={chosen} onZoom={setZoom} />
                      <span className="cp-body">
                        <span className="cp-name">
                          {chosen.name}
                          <LotParts l={chosen} />
                        </span>
                        <Price l={chosen} />
                      </span>
                    </div>
                  )}
                  {chosen.detail.trim() && (
                    <details className="cp-detail">
                      <summary>Détails</summary>
                      <p>{chosen.detail}</p>
                    </details>
                  )}
                  {opts.map((o) => (
                    <label key={o.id} className="cp-line cp-option">
                      <input
                        type="checkbox"
                        checked={o.selected}
                        disabled={locked}
                        onChange={(e) =>
                          setChoices((c) => ({
                            ...c,
                            options: { ...c.options, [o.id]: e.target.checked },
                          }))
                        }
                      />
                      <span className="cp-body">
                        <span className="cp-name">Option · {o.name}</span>
                        <Price l={o} />
                      </span>
                    </label>
                  ))}
                </article>
              );
            })}
          </section>
        ))}

        {(fixed.length > 0 || delivery) && (
          <section className="cp-section">
            <h2>Prestations</h2>
            <article className="cp-product">
              {fixed.map((e) => (
                <div key={e.id} className="cp-line">
                  <span className="cp-body">
                    <span className="cp-name">{e.name}</span>
                    <Price l={e} />
                  </span>
                </div>
              ))}
              {delivery && (
                <div className="cp-line">
                  <span className="cp-body">
                    <span className="cp-name">
                      {delivery.name}
                      <small>
                        {delivery.chargePercent} % de la marchandise retenue
                      </small>
                    </span>
                    <Price l={delivery} />
                  </span>
                </div>
              )}
            </article>
          </section>
        )}

        <section className="cp-section cp-terms">
          <h2>Conditions</h2>
          <dl>
            <dt>Paiement</dt>
            <dd>{s.terms}</dd>
            {/* Audit architecte du 12/12/2026 : le délai figé avec la révision,
                en semaines, le même que sur le PDF ; jamais une date calculée
                le jour où le client ouvre la page. */}
            {s.leadText ? (
              <>
                <dt>Délai estimé</dt>
                <dd>{s.leadText}</dd>
              </>
            ) : estimate ? (
              <>
                <dt>Délai estimé</dt>
                <dd>{clientLeadText(estimate)}</dd>
              </>
            ) : null}
            <dt>Livraison souhaitée</dt>
            <dd>
              {s.delivery}
              <small className="cp-delivery-note">{DELIVERY_WISH_NOTE}</small>
            </dd>
            {accessLines(s.access).length > 0 && (
              <>
                <dt>Accès</dt>
                <dd>{accessLines(s.access).join(" · ")}</dd>
              </>
            )}
            {s.note.trim() && (
              <>
                <dt>Remarques</dt>
                <dd className="preline">{s.note}</dd>
              </>
            )}
          </dl>
          <a className="button" href={pdfHref} download>
            Télécharger le PDF
          </a>
        </section>

      </div>
      <aside className="cp-total" aria-live="polite">
        <details ref={summary}>
          <summary>
            <span>
              {s.vatFranchise ? "Total" : "Total TVAC"}
              {changed && <small>selon vos choix</small>}
            </span>
            <strong>{money(f.gross)}</strong>
          </summary>
          <div className="cp-breakdown">
            {s.vatFranchise ? (
              <p className="cp-note">{FRANCHISE_NOTICE}</p>
            ) : (
              <div>
                <span>Total HTVA</span>
                <span>{money(f.net)}</span>
              </div>
            )}
            {f.taxLines.map((t) => (
              <div key={t.rate}>
                <span>TVA {t.rate} %</span>
                <span>{money(t.amount)}</span>
              </div>
            ))}
            {schedule.map((st) => (
              <div key={st.label}>
                <span>{st.label}</span>
                <span>{money(st.amount)}</span>
              </div>
            ))}
            {!locked && (
              <p className="cp-until">
                Prix garantis jusqu'au {longDate(expiresAt)}
              </p>
            )}
            {!locked && (
              <a
                className="cp-to-feedback"
                href="#remarques"
                onClick={() => {
                  setFeedbackOpen(true);
                  if (
                    summary.current &&
                    !window.matchMedia("(min-width: 1024px)").matches
                  )
                    summary.current.open = false;
                }}
              >
                Envoyer une remarque sans accepter
              </a>
            )}
            {!locked && !principleOnly && (
              <a
                className="cp-to-accept"
                href="#accepter"
                onClick={() => {
                  // Téléphone : le détail se replie pour laisser voir le formulaire.
                  if (
                    summary.current &&
                    !window.matchMedia("(min-width: 1024px)").matches
                  )
                    summary.current.open = false;
                }}
              >
                Accepter la proposition
              </a>
            )}
          </div>
        </details>
      </aside>
      </div>

      {!locked && (
        <details
          className="cp-section cp-feedback"
          id="remarques"
          open={feedbackOpen}
          onToggle={(e) => setFeedbackOpen(e.currentTarget.open)}
        >
          <summary>
            <h2>Pas encore prêt à valider ?</h2>
            <span className="cp-feedback-hint">
              {feedback
                ? `Envoyé le ${new Date(feedback.at).toLocaleString("fr-BE", {
                    dateStyle: "long",
                    timeStyle: "short",
                    timeZone: "Europe/Brussels",
                  })}. Vous pouvez en envoyer un autre.`
                : "Envoyez vos choix ou une question, sans engagement."}
            </span>
          </summary>
          <p className="cp-note">
            Vos choix ci-dessus partent vers {from}, avec un mot si vous le
            souhaitez. Une proposition ajustée vous revient.
          </p>
          {feedback && (
            <p className="cp-sent" role="status">
              Message envoyé le{" "}
              {new Date(feedback.at).toLocaleString("fr-BE", {
                dateStyle: "long",
                timeStyle: "short",
                timeZone: "Europe/Brussels",
              })}
              . Vous pouvez en envoyer un autre.
            </p>
          )}
          <Form method="post" className="cp-form" key={feedback?.at ?? "new"}>
            <input type="hidden" name="choices" value={JSON.stringify(choices)} />
            <div className="cp-names">
              <label>
                Prénom
                <input
                  name="firstName"
                  autoComplete="given-name"
                  required
                  maxLength={60}
                  defaultValue={
                    feedback ? splitName(feedback.name).first : s.firstName || ""
                  }
                />
              </label>
              <label>
                Nom
                <input
                  name="lastName"
                  autoComplete="family-name"
                  required
                  maxLength={60}
                  defaultValue={
                    feedback ? splitName(feedback.name).last : s.lastName || ""
                  }
                />
              </label>
            </div>
            <label>
              <span className="field-label">
                Un mot pour {from}{" "}
                <span className="field-optional">facultatif</span>
              </span>
              <textarea name="message" rows={4} maxLength={2000} />
            </label>
            {feedbackError && (
              <p role="alert" className="error">
                {feedbackError}
              </p>
            )}
            <button
              name="intent"
              value="feedback"
              disabled={busy}
              aria-busy={sending === "feedback" || undefined}
            >
              {sending === "feedback"
                ? "Envoi des remarques…"
                : "Envoyer sans accepter"}
            </button>
          </Form>
        </details>
      )}

      {principleOnly && (
        <section className="cp-section cp-accept" id="accepter">
          <h2>Accord de principe</h2>
          <p className="cp-note">
            Cette proposition n'est pas encore une offre ferme :{" "}
            {liste(missing)} {missing.length > 1 ? "restent" : "reste"} à
            confirmer. Si elle vous convient, dites-le avec{" "}
            <a
              href="#remarques"
              onClick={() => setFeedbackOpen(true)}
            >
              « Envoyer une remarque sans accepter »
            </a>. {from} vous enverra ensuite la
            version complète, que vous pourrez accepter.
          </p>
        </section>
      )}

      {!locked && !principleOnly && !confirmTo && (
        <section className="cp-section cp-accept" id="accepter">
          <h2>Accepter la proposition</h2>
          <p className="cp-note">
            L'accord ferme en ligne se confirme par un lien envoyé à votre
            adresse e-mail, qui ne figure pas sur cette proposition. Demandez à{" "}
            {from} de l'ajouter, ou dites que la proposition vous convient avec{" "}
            <a
              href="#remarques"
              onClick={() => setFeedbackOpen(true)}
            >
              « Envoyer une remarque sans accepter »
            </a>.
          </p>
        </section>
      )}

      {!locked && !principleOnly && confirmTo && (
        <section className="cp-section cp-accept" id="accepter">
          <h2>Accepter la proposition</h2>
          {pending ? (
            <p className="cp-pending" role="status" tabIndex={-1} ref={pendingNote}>
              <strong>Vérifiez votre boîte e-mail.</strong> Un lien de
              confirmation vient d'être envoyé à {pending.sentTo}, dans un
              e-mail au nom de {from}. Votre accord
              n'est enregistré qu'après un clic sur ce lien, valable jusqu'au{" "}
              {stamp(pending.expiresAt)} (heure de Bruxelles). Rien reçu ?
              Regardez dans les indésirables, ou renvoyez le formulaire
              ci-dessous.
            </p>
          ) : null}
          <p className="cp-note">
            Vous acceptez la proposition telle que composée ci-dessus, pour{" "}
            <strong>{money(f.gross)}{s.vatFranchise ? "" : " TVAC"}</strong>. Pour vérifier qu'il s'agit
            bien de vous, un lien de confirmation part à {confirmTo}, dans un
            e-mail au nom de {from} ; l'accord est enregistré quand vous le
            suivez. {from} confirme ensuite la
            commande. Votre exemplaire signé (PDF) se télécharge ensuite sur
            cette page.
          </p>
          <Form method="post" className="cp-form" {...acceptCheck.props}>
            <input type="hidden" name="choices" value={JSON.stringify(choices)} />
            <div className="cp-names">
              <Champ label="Prénom" requis erreur={acceptCheck.erreurs.firstName}>
                <input
                  name="firstName"
                  autoComplete="given-name"
                  required
                  maxLength={80}
                  data-requis="Indiquez votre prénom."
                />
              </Champ>
              <Champ label="Nom" requis erreur={acceptCheck.erreurs.lastName}>
                <input
                  name="lastName"
                  autoComplete="family-name"
                  required
                  maxLength={80}
                  data-requis="Indiquez votre nom."
                />
              </Champ>
            </div>
            {/* L'adresse se donne au moment de commander (Cyril, 13/12/2026). */}
            {needsAddress && (
              <OrderAddressFields
                errors={acceptCheck.erreurs}
                intro={`Où livrer votre commande ? ${from} vous contactera pour fixer le jour.`}
              />
            )}
            <label>
              Remarque pour {from} (facultatif)
              <textarea name="remark" rows={3} maxLength={2000} />
            </label>
            <label className="cp-agree">
              <input
                type="checkbox"
                name="terms"
                required
                checked={terms}
                onChange={(e) => setTerms(e.currentTarget.checked)}
              />
              <span>
                {/* Textes juridiques validés par Cyril le 12/12/2026 : le
                    client d'un bureau accepte les conditions du bureau. */}
                {seller?.kind === "firm" ? (
                  seller.termsUrl ? (
                    <>
                      J'accepte les{" "}
                      <a href={seller.termsUrl} target="_blank" rel="noopener noreferrer">
                        conditions de vente
                      </a>{" "}
                      de {from}.
                    </>
                  ) : (
                    <>J'accepte les conditions de vente de {from} indiquées dans cette proposition.</>
                  )
                ) : (
                  <>
                    J'accepte les{" "}
                    <a href={SALES_TERMS_URL} target="_blank" rel="noopener noreferrer">
                      conditions générales de vente
                    </a>{" "}
                    de Mikado Deco.
                  </>
                )}
              </span>
            </label>
            <label className="cp-agree">
              <input
                type="checkbox"
                name="firm"
                required
                checked={firm}
                onChange={(e) => setFirm(e.currentTarget.checked)}
              />
              <span>
                {consumer
                  ? "Je confirme ma commande. Je sais que les articles fabriqués à ma demande (sur mesure, tissu ou finition choisis) ne peuvent être ni annulés ni repris."
                  : "Je confirme que ma commande est ferme et ne peut être ni annulée ni modifiée."}
              </span>
            </label>
            {consumer && (
              <p className="muted">
                Pour les autres articles, vous disposez de 14 jours après la
                livraison pour vous rétracter, en prévenant {from} par écrit.
                Les frais de retour sont à votre charge.
              </p>
            )}
            {error && !errorField && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button
              className="primary"
              name="intent"
              value="accept"
              disabled={busy || !terms || !firm}
              aria-busy={sending === "accept" || undefined}
            >
              {sending === "accept"
                ? "Envoi du lien de confirmation…"
                : pending
                  ? "Renvoyer le lien de confirmation"
                  : "Accepter le devis avec obligation de paiement"}
            </button>
          </Form>
        </section>
      )}

      <footer className="cp-foot">
        <strong>{from}</strong>
        {lines.address && <span className="preline">{lines.address}</span>}
        {lines.contact.length > 0 && <span>{lines.contact.join(" · ")}</span>}
        {seller?.vat && <span>{sellerVatLabel(seller)} {seller.vat}</span>}
        {seller?.legal?.map((l) => <span key={l}>{l}</span>)}
      </footer>

      <PhotoZoom zoom={zoom} onClose={() => setZoom(null)} />
    </div>
    </PriceModeContext.Provider>
  );
}
