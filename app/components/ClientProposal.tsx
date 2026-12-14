import { clientLeadText, type DeliveryEstimate } from "../domain/lead-time";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Form, useLocation, useNavigation } from "react-router";
import {
  fiscalTotals,
  FRANCHISE_NOTICE,
  franchiseView,
  lineTotal,
  lineTax,
  optionsOf,
  paymentSchedule,
  quoteSections,
  services,
  type Line,
  type QuoteState,
  DELIVERY_WISH_NOTE,
  accessLines,
  inClientLanguage,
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
import { useT } from "../i18n/react";
import { SignCard } from "./SignCard";

type PriceMode = "htva" | "tvac" | "franchise";
const PriceModeContext = createContext<PriceMode>("htva");
function Price({ l }: { l: Line }) {
  const mode = useContext(PriceModeContext);
  const { t, money } = useT();
  const tvac = mode === "tvac";
  const total = lineTotal(l) + (tvac ? lineTax(l) : 0);
  const unit = tvac && l.qty > 1 ? Math.round(total / l.qty) : l.price;
  return (
    <span className="cp-price">
      {money(total)}
      <small>
        {[
          l.qty > 1 && `${l.qty} × ${money(unit)}`,
          l.discount > 0 && t("remise {n} %", { n: String(l.discount).replace(".", ",") }),
          mode === "franchise" ? null : tvac ? t("TVAC") : t("HTVA"),
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
    </span>
  );
}

function LotParts({ l }: { l: Line }) {
  const { t } = useT();
  if (!l.parts?.length) return null;
  return (
    <>
      <small className="cp-lot">
        {l.parts.length > 1
          ? t("Lot de {n} produits", { n: l.parts.length })
          : t("Lot de {n} produit", { n: l.parts.length })}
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

export function nameParts(name: string) {
  const [title, ...rest] = name.split(" - ");
  return { title: title.trim(), finish: rest.map((r) => r.trim()).filter(Boolean).join(" · ") };
}
function ProductName({ name }: { name: string }) {
  const { title, finish } = nameParts(name);
  return (
    <>
      <span className="cp-title">{title}</span>
      {finish && <small className="cp-finish">{finish}</small>}
    </>
  );
}

const DETAIL_SHORT = 180;
export function shortDetail(text: string) {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= DETAIL_SHORT + 40) return null;
  const cut = t.slice(0, DETAIL_SHORT);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(" "));
  return `${t.slice(0, end > 80 ? end + (t[end] === "." ? 1 : 0) : DETAIL_SHORT).trim()}…`;
}
function Detail({ text }: { text: string }) {
  const { t } = useT();
  const [all, setAll] = useState(false);
  const short = shortDetail(text);
  return (
    <details className="cp-detail">
      <summary>{t("Détails")}</summary>
      <p className="preline">
        {short && !all ? short : text.trim()}{" "}
        {short && (
          <button type="button" className="text-button cp-more" onClick={() => setAll((v) => !v)}>
            {all ? t("Réduire") : t("Lire la suite")}
          </button>
        )}
      </p>
    </details>
  );
}

function Photo({ l, onZoom }: { l: Line; onZoom: (z: Zoom) => void }) {
  const { t } = useT();
  const src = safeImage(l.image);
  if (!src) return null;
  return (
    <button
      type="button"
      className="cp-photo-button"
      aria-label={t("Agrandir la photo : {name}", { name: l.name })}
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

function PhotoZoom({ zoom, onClose }: { zoom: Zoom | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useT();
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
        {t("Fermer")}
      </button>
    </dialog>
  );
}

export function ClientProposal({
  state,
  seller,
  number,
  publishedNumber,
  issuedAt,
  expiresAt,
  pdfHref,
  termsHref = null,
  decision = null,
  error,
  feedback = null,
  feedbackError,
  missing = [],
  needsAddress = false,
  errorField,
  confirmTo = null,
  pending = null,
  transfer = null,
  estimate = null,
}: {
  estimate?: DeliveryEstimate | null;
  confirmTo?: string | null;
  pending?: { sentTo: string; expiresAt: string } | null;
  transfer?: {
    name: string;
    iban: string;
    bic: string;
    amount: number;
    label: string;
    reference: string;
    qr: string;
  } | null;
  missing?: string[];
  needsAddress?: boolean;
  errorField?: string;
  feedback?: { name: string; at: string } | null;
  feedbackError?: string;
  decision?: {
    name: string;
    acceptedAt: string;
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
  termsHref?: string | null;
}) {
  const { t, tx, money, stamp, longDate, list } = useT();
  const [picked, setChoices] = useState<Choices>(() => initialChoices(state));
  const choices = decision?.choices ?? picked;
  const locked = Boolean(decision);
  const principleOnly = !locked && missing.length > 0;
  const acceptCheck = useVerification(
    error && errorField ? { error, field: errorField } : null,
  );
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const sending =
    navigation.state === "submitting"
      ? String(navigation.formData?.get("intent") ?? "")
      : "";
  const [terms, setTerms] = useState(false);
  const [showSigned, setShowSigned] = useState(false);
  const [firm, setFirm] = useState(false);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(Boolean(feedbackError));
  useEffect(() => {
    if (feedbackError) setFeedbackOpen(true);
  }, [feedbackError]);
  const summary = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches && summary.current)
      summary.current.open = true;
  }, []);
  const banner = useRef<HTMLParagraphElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const codeCheck = useVerification(
    error && errorField === "code" ? { error, field: "code" } : null,
  );
  useEffect(() => {
    if (!pending) return;
    setEditing(false);
    codeInput.current?.focus();
  }, [pending]);
  const location = useLocation();
  const addressEndpoint = `${location.pathname.replace(/\/$/, "")}/adresses`;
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
      setFreshAccord(true);
      window.scrollTo({ top: 0 });
      banner.current?.focus({ preventScroll: true });
    }
    wasLocked.current = locked;
  }, [locked]);
  const s = useMemo(
    () => inClientLanguage(franchiseView(applyChoices(state, choices))),
    [state, choices],
  );
  const f = fiscalTotals(s);
  const schedule = paymentSchedule(s, f.gross);
  const changed =
    !locked && JSON.stringify(choices) !== JSON.stringify(initialChoices(state));
  const from = seller?.name || "Mikado Deco";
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
    <div className={`cp${decision && !showSigned ? " is-signed" : ""}`}>
      <div className="cp-top">
      <div className="cp-main">
        {decision && (
          <div className="cp-accepted" role="status" tabIndex={-1} ref={banner}>
            <SignCard
              title={s.project}
              subtitle={`${from} · ${number} · ${money(f.gross)}${s.vatFranchise ? "" : ` ${t("TVAC")}`}`}
              from={from}
              signer={decision.name}
              clientSigned
              sellerSigned={Boolean(decision.confirmedAt)}
              fresh={freshAccord}
            >
              {transfer ? (
                <div className="sign-pay">
                  <div className="sign-pay-qr" aria-hidden="true" dangerouslySetInnerHTML={{ __html: transfer.qr }} />
                  <div>
                    <p className="sign-pay-title">
                      {t("Virez {amount} ({label}) pour lancer la commande.", {
                        amount: money(transfer.amount),
                        label: transfer.label.toLowerCase(),
                      })}
                    </p>
                    <dl className="sign-pay-rows">
                      <dt>{t("Bénéficiaire")}</dt>
                      <dd>{transfer.name}</dd>
                      <dt>{t("IBAN")}</dt>
                      <dd>{transfer.iban}</dd>
                      {transfer.bic && (
                        <>
                          <dt>{t("BIC")}</dt>
                          <dd>{transfer.bic}</dd>
                        </>
                      )}
                      <dt>{t("Communication")}</dt>
                      <dd>{transfer.reference}</dd>
                    </dl>
                    <p className="sign-pay-note">{t("Scannez le QR code avec votre application bancaire : le virement se remplit tout seul.")}</p>
                  </div>
                </div>
              ) : firstPayment && (
                <p className="sign-next">
                  {t("Prochaine étape : {step}, {amount}.", {
                    step: firstPayment.label.toLowerCase(),
                    amount: money(firstPayment.amount) + (s.vatFranchise ? "" : ` ${t("TVAC")}`),
                  })}{" "}
                  {iban
                    ? decision.confirmedAt
                      ? t("À verser sur le compte {iban} de {from}, avec la référence {number}, dès maintenant.", { iban, from, number })
                      : t("À verser sur le compte {iban} de {from}, avec la référence {number}, dès que la commande est confirmée.", { iban, from, number })
                    : decision.confirmedAt
                      ? t("{from} vous indique où le verser.", { from })
                      : t("{from} vous indique où le verser en confirmant la commande.", { from })}
                </p>
              )}
              <p className="sign-links">
                <a className="button sign-receipt" href={pdfHref} download>
                  {t("Télécharger votre exemplaire signé (PDF)")}
                </a>
                <button type="button" className="text-button" onClick={() => setShowSigned((v) => !v)}>
                  {showSigned ? t("Masquer le détail") : t("Voir le détail de la proposition")}
                </button>
              </p>
            </SignCard>
          </div>
        )}
        <header className="cp-head">
          {logo && <img className="cp-logo" src={logo} alt={t("Logo de {from}", { from })} />}
          <p className="cp-from">{from}</p>
          <h1>{s.project}</h1>
          <p className="cp-meta">
            {who && <>{t("Proposition pour {who}", { who })} · </>}
            {number} · {t("révision {n}", { n: publishedNumber })}
            {issuedAt && <> · {longDate(issuedAt)}</>}
          </p>
          <p className="cp-validity">
            {t("Prix garantis jusqu'au {date} à 23 h 59 (heure de Bruxelles).", {
              date: longDate(expiresAt),
            })}
          </p>
        </header>

        {quoteSections(s).map((section, i, all) => (
          <section key={section.id} className="cp-section cp-room">
            <h2 className="cp-room-head">
              {all.length > 1 && <span className="cp-room-n">{i + 1}</span>}
              {section.title}
            </h2>
            {section.groups.map((g) => {
              const chosen = g.items.find((i) => i.id === g.selected)!;
              const opts = optionsOf(s, g.id).filter((e) => !e.deliveryFee);
              return (
                <article key={g.id} className="cp-product">
                  {g.items.length > 1 ? (
                    <fieldset className="cp-choices">
                      <legend>
                        {locked
                          ? t("Votre choix parmi {n} propositions", { n: g.items.length })
                          : t("{n} propositions, choisissez celle qui vous convient", { n: g.items.length })}
                      </legend>
                      {g.items.map((item) => {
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
                                <ProductName name={item.name} />
                                <LotParts l={item} />
                                {item.id !== g.selected && diff !== 0 && (
                                  <small>
                                    {diff > 0 ? "+" : "−"}
                                    {t("{amount} TVAC sur votre total", { amount: money(Math.abs(diff)) })}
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
                          <ProductName name={chosen.name} />
                          <LotParts l={chosen} />
                        </span>
                        <Price l={chosen} />
                      </span>
                    </div>
                  )}
                  {chosen.detail.trim() && <Detail text={chosen.detail} />}
                  {opts.length > 0 && (
                    <p className="cp-options-head">
                      {locked ? t("En option") : t("En option, à ajouter si vous le souhaitez")}
                    </p>
                  )}
                  {opts.map((o) => (
                    <label key={o.id} className={`cp-line cp-option${o.selected ? " is-on" : ""}`}>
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
                      <Photo l={o} onZoom={setZoom} />
                      <span className="cp-body">
                        <span className="cp-name">
                          <ProductName name={o.name} />
                          <small className="cp-option-state">
                            {o.selected ? t("Ajoutée à votre total") : t("Pas comprise dans le total")}
                          </small>
                        </span>
                        <span className="cp-plus">
                          {o.selected ? null : "+ "}
                          <Price l={o} />
                        </span>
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
            <h2>{t("Prestations")}</h2>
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
                        {t("{n} % de la marchandise retenue", { n: delivery.chargePercent ?? 0 })}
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
          <h2>{t("Conditions")}</h2>
          <dl>
            <dt>{t("Paiement")}</dt>
            <dd>{s.terms}</dd>
            {s.leadText ? (
              <>
                <dt>{t("Délai estimé")}</dt>
                <dd>{s.leadText}</dd>
              </>
            ) : estimate ? (
              <>
                <dt>{t("Délai estimé")}</dt>
                <dd>{clientLeadText(estimate, s.language)}</dd>
              </>
            ) : null}
            <dt>{t("Livraison souhaitée")}</dt>
            <dd>
              {s.delivery}
              <small className="cp-delivery-note">{t(DELIVERY_WISH_NOTE)}</small>
            </dd>
            {accessLines(s.access, s.language).length > 0 && (
              <>
                <dt>{t("Accès")}</dt>
                <dd>{accessLines(s.access, s.language).join(" · ")}</dd>
              </>
            )}
            {s.note.trim() && (
              <>
                <dt>{t("Remarques")}</dt>
                <dd className="preline">{s.note}</dd>
              </>
            )}
          </dl>
          <a className="button" href={pdfHref} download>
            {t("Télécharger le PDF")}
          </a>
        </section>

      </div>
      <aside className="cp-total" aria-live="polite">
        <details ref={summary}>
          <summary>
            <span>
              {s.vatFranchise ? t("Total") : t("Total TVAC")}
              {changed && <small>{t("selon vos choix")}</small>}
            </span>
            <strong>{money(f.gross)}</strong>
          </summary>
          <div className="cp-breakdown">
            {s.vatFranchise ? (
              <p className="cp-note">{t(FRANCHISE_NOTICE)}</p>
            ) : (
              <div>
                <span>{t("Total HTVA")}</span>
                <span>{money(f.net)}</span>
              </div>
            )}
            {f.taxLines.map((tl) => (
              <div key={tl.rate}>
                <span>{t("TVA {n} %", { n: tl.rate })}</span>
                <span>{money(tl.amount)}</span>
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
                {t("Prix garantis jusqu'au {date}", { date: longDate(expiresAt) })}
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
                {t("Envoyer une remarque sans accepter")}
              </a>
            )}
            {!locked && !principleOnly && (
              <a
                className="cp-to-accept"
                href="#accepter"
                onClick={(e) => {
                  if (
                    summary.current &&
                    !window.matchMedia("(min-width: 1024px)").matches
                  )
                    summary.current.open = false;
                  const target = document.getElementById("accepter");
                  if (!target) return;
                  e.preventDefault();
                  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                  target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
                  history.replaceState(null, "", "#accepter");
                  const first = target.querySelector<HTMLInputElement>("input:not([type=hidden]):not([type=checkbox])");
                  setTimeout(() => first?.focus({ preventScroll: true }), reduce ? 0 : 450);
                }}
              >
                {confirmTo ? t("Signer la proposition") : t("Accepter la proposition")}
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
            <h2>{t("Pas encore prêt à valider ?")}</h2>
            <span className="cp-feedback-hint">
              {feedback
                ? t("Envoyé le {date}. Vous pouvez en envoyer un autre.", { date: stamp(feedback.at) })
                : t("Envoyez vos choix ou une question, sans engagement.")}
            </span>
          </summary>
          <p className="cp-note">
            {t("Vos choix ci-dessus partent vers {from}, avec un mot si vous le souhaitez. Une proposition ajustée vous revient.", { from })}
          </p>
          {feedback && (
            <p className="cp-sent" role="status">
              {t("Message envoyé le {date}. Vous pouvez en envoyer un autre.", { date: stamp(feedback.at) })}
            </p>
          )}
          <Form method="post" className="cp-form" key={feedback?.at ?? "new"}>
            <input type="hidden" name="choices" value={JSON.stringify(choices)} />
            <div className="cp-names">
              <label>
                {t("Prénom")}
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
                {t("Nom")}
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
                {t("Un mot pour {from}", { from })}{" "}
                <span className="field-optional">{t("facultatif")}</span>
              </span>
              <textarea name="message" rows={4} maxLength={2000} />
            </label>
            {feedbackError && (
              <p role="alert" className="error">
                {t(feedbackError)}
              </p>
            )}
            <button
              name="intent"
              value="feedback"
              disabled={busy}
              aria-busy={sending === "feedback" || undefined}
            >
              {sending === "feedback"
                ? t("Envoi des remarques…")
                : t("Envoyer sans accepter")}
            </button>
          </Form>
        </details>
      )}

      {principleOnly && (
        <section className="cp-section cp-accept" id="accepter">
          <h2>{t("Accord de principe")}</h2>
          <p className="cp-note">
            {(() => {
              const vars = {
                missing: list(missing.map((m) => t(m))),
                from,
                link: (
                  <a href="#remarques" onClick={() => setFeedbackOpen(true)}>
                    « {t("Envoyer une remarque sans accepter")} »
                  </a>
                ),
              };
              return missing.length > 1
                ? tx("Cette proposition n'est pas encore une offre ferme : {missing} restent à confirmer. Si elle vous convient, dites-le avec {link}. {from} vous enverra ensuite la version complète, que vous pourrez accepter.", vars)
                : tx("Cette proposition n'est pas encore une offre ferme : {missing} reste à confirmer. Si elle vous convient, dites-le avec {link}. {from} vous enverra ensuite la version complète, que vous pourrez accepter.", vars);
            })()}
          </p>
        </section>
      )}

      {!locked && !principleOnly && !confirmTo && (
        <section className="cp-section cp-accept" id="accepter">
          <h2>{t("Accepter la proposition")}</h2>
          <p className="cp-note">
            {tx(
              "L'accord ferme en ligne se confirme par un lien envoyé à votre adresse e-mail, qui ne figure pas sur cette proposition. Demandez à {from} de l'ajouter, ou dites que la proposition vous convient avec {link}.",
              {
                from,
                link: (
                  <a href="#remarques" onClick={() => setFeedbackOpen(true)}>
                    « {t("Envoyer une remarque sans accepter")} »
                  </a>
                ),
              },
            )}
          </p>
        </section>
      )}

      {!locked && !principleOnly && confirmTo && (
        <section className="cp-section cp-accept" id="accepter">
          <h2>{t("Signer la proposition")}</h2>
          <SignCard
            title={s.project}
            subtitle={`${from} · ${number} · ${money(f.gross)}${s.vatFranchise ? "" : ` ${t("TVAC")}`}`}
            from={from}
            clientSigned={false}
            sellerSigned={false}
          >
            {pending && !editing ? (
              <Form method="post" className="sign-code" {...codeCheck.props}>
                <Champ
                  label={t("Code reçu par e-mail")}
                  requis
                  erreur={codeCheck.erreurs.code}
                  aide={t("Envoyé à {to}, valable jusqu'à {time}. Regardez aussi dans les indésirables.", {
                    to: pending.sentTo,
                    time: new Date(pending.expiresAt).toLocaleTimeString(s.language === "fr" ? "fr-BE" : s.language === "nl" ? "nl-BE" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" }),
                  })}
                >
                  <input
                    ref={codeInput}
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9 ]{6,7}"
                    maxLength={7}
                    required
                    placeholder="123 456"
                    data-requis={t("Tapez les 6 chiffres du code reçu par e-mail.")}
                    data-format={t("Tapez les 6 chiffres du code reçu par e-mail.")}
                  />
                </Champ>
                <div className="sign-row">
                  <button
                    className="primary sign-button"
                    name="intent"
                    value="code"
                    disabled={busy}
                    aria-busy={sending === "code" || undefined}
                  >
                    {sending === "code" ? t("Signature…") : t("Signer")}
                  </button>
                  {error && !errorField && (
                    <p role="alert" className="error sign-message">
                      {t(error)}
                    </p>
                  )}
                </div>
                <p className="sign-links">
                  <button className="text-button" name="intent" value="resend" formNoValidate disabled={busy}>
                    {sending === "resend" ? t("Envoi…") : t("Renvoyer un code")}
                  </button>
                  <button type="button" className="text-button" onClick={() => setEditing(true)}>
                    {t("Modifier mes informations")}
                  </button>
                </p>
              </Form>
            ) : (
              <p className="sign-hint">
                {t("Complétez vos informations ci-dessous, puis signez : un code vous est envoyé par e-mail à {to} pour confirmer que c'est bien vous.", { to: confirmTo })}
              </p>
            )}
          </SignCard>
          {(!pending || editing) && (
          <Form method="post" className="cp-form" {...acceptCheck.props}>
            <input type="hidden" name="choices" value={JSON.stringify(choices)} />
            <div className="cp-names">
              <Champ label={t("Prénom")} requis erreur={acceptCheck.erreurs.firstName}>
                <input
                  name="firstName"
                  autoComplete="given-name"
                  required
                  maxLength={80}
                  defaultValue={s.firstName || ""}
                  data-requis={t("Indiquez votre prénom.")}
                />
              </Champ>
              <Champ label={t("Nom")} requis erreur={acceptCheck.erreurs.lastName}>
                <input
                  name="lastName"
                  autoComplete="family-name"
                  required
                  maxLength={80}
                  defaultValue={s.lastName || ""}
                  data-requis={t("Indiquez votre nom.")}
                />
              </Champ>
            </div>
            {needsAddress && (
              <OrderAddressFields
                errors={acceptCheck.erreurs}
                intro={t("Où livrer votre commande ? {from} vous contactera pour fixer le jour.", { from })}
                endpoint={addressEndpoint}
                defaults={s.shipping}
              />
            )}
            <label>
              {t("Remarque pour {from} (facultatif)", { from })}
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
                {seller?.kind === "firm" ? (
                  termsHref || seller.termsUrl ? (
                    tx("J'accepte les {link} de {from}.", {
                      from,
                      link: (
                        <a href={termsHref || seller.termsUrl} target="_blank" rel="noopener noreferrer">
                          {t("conditions de vente")}
                        </a>
                      ),
                    })
                  ) : (
                    t("J'accepte les conditions de vente de {from} indiquées dans cette proposition.", { from })
                  )
                ) : (
                  <>
                    {tx("J'accepte les {link} de Mikado Deco.", {
                      link: (
                        <a href={SALES_TERMS_URL} target="_blank" rel="noopener noreferrer">
                          {t("conditions générales de vente")}
                        </a>
                      ),
                    })}
                    {s.language !== "fr" && (
                      <small className="cp-lang-note"> {t("(document en français)")}</small>
                    )}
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
                  ? t("Je confirme ma commande. Je sais que les articles fabriqués à ma demande (sur mesure, tissu ou finition choisis) ne peuvent être ni annulés ni repris.")
                  : t("Je confirme que ma commande est ferme et ne peut être ni annulée ni modifiée.")}
              </span>
            </label>
            {consumer && (
              <p className="muted">
                {t("Pour les autres articles, vous disposez de 14 jours après la livraison pour vous rétracter, en prévenant {from} par écrit. Les frais de retour sont à votre charge.", { from })}
              </p>
            )}
            <div className="sign-row">
              <button
                className="primary sign-button"
                name="intent"
                value="accept"
                disabled={busy || !terms || !firm}
                aria-busy={sending === "accept" || undefined}
              >
                {sending === "accept"
                  ? t("Envoi du code…")
                  : t("Signer pour {total}", { total: `${money(f.gross)}${s.vatFranchise ? "" : ` ${t("TVAC")}`}` })}
              </button>
              {error && !errorField ? (
                <p role="alert" className="error sign-message">
                  {t(error)}
                </p>
              ) : (
                (!terms || !firm) && (
                  <p className="muted sign-message">{t("Cochez les deux cases pour signer.")}</p>
                )
              )}
            </div>
          </Form>
          )}
        </section>
      )}

      <footer className="cp-foot">
        <strong>{from}</strong>
        {lines.address && <span className="preline">{lines.address}</span>}
        {lines.contact.length > 0 && <span>{lines.contact.join(" · ")}</span>}
        {seller?.vat && <span>{t(sellerVatLabel(seller))} {seller.vat}</span>}
        {seller?.legal?.map((l) => <span key={l}>{l}</span>)}
      </footer>

      <PhotoZoom zoom={zoom} onClose={() => setZoom(null)} />
    </div>
    </PriceModeContext.Provider>
  );
}
