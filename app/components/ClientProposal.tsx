import { clientLeadText, type DeliveryEstimate } from "../domain/lead-time";
import { Fragment, lazy, Suspense, createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Form, useLocation, useNavigation } from "react-router";
import {
  chosen as chosenItem,
  fiscalTotals,
  FRANCHISE_NOTICE,
  franchiseView,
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
import { displayLineTotal, displayUnitPrice, type PdfPriceMode } from "../domain/quote-prices";
import {
  applyChoices,
  initialChoices,
  type Choices,
} from "../domain/proposal";
import { safeLogo, sellerLines, sellerVatLabel, type Seller } from "../domain/seller";
import { SALES_TERMS_URL } from "../domain/legal";
import { safeImage } from "./LegacyQuoteDocument";
import { sized } from "./catalog/image";
import { manualCaption, publicMeasure } from "../domain/manual-display";
import { ManualVisual } from "./quote/ManualVisual";
import { splitName } from "../domain/person";
import { Champ, useVerification } from "./form/Champ";
import * as ServerAddress from "./quote/OrderAddressFields";
import { useT } from "../i18n/react";
import type { Vars } from "../i18n/core";
import { SignCard } from "./SignCard";
import { jeton } from "../design/jetons";
import { Checkbox } from "~/components/ui/checkbox";
import * as ServerRadio from "./ui/radio-group";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

type PriceMode = PdfPriceMode | "franchise";
const PriceModeContext = createContext<{ mode: PriceMode; measureMode?: PdfPriceMode }>({ mode: "htva" });
function Price({ l }: { l: Line }) {
  const { mode, measureMode } = useContext(PriceModeContext);
  const { t, money, lang } = useT();
  const basis = mode === "tvac" ? "tvac" : "htva";
  const total = displayLineTotal(l, basis);
  const unit = displayUnitPrice(l, basis);
  return (
    <span className="cp-price">
      {money(total)}
      <small>
        {[
          publicMeasure(l, lang, mode !== "franchise", measureMode),
          l.qty > 1 && `${l.qty} × ${money(unit)}`,
          l.discount > 0 && t("remise {n} %", { n: String(l.discount).replace(".", ",") }),
          mode === "franchise" ? null : mode === "tvac" ? t("TVAC") : t("HTVA"),
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
    </span>
  );
}

function LotParts({ l }: { l: Line }) {
  const { t, lang } = useT();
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
            <ManualVisual line={p} className="cp-photo" />
            {p.qty * l.qty} × {[p.name, manualCaption(p, lang), publicMeasure(p, lang, false)].filter(Boolean).join(" · ")}
          </span>
        ))}
      </span>
    </>
  );
}

export function nameParts(name: string, reference?: string) {
  const [title, ...parts] = name.split(" - ").map((s) => s.trim());
  const finish = parts.filter((s) => s && s !== title);

  if (reference && ![name, title, ...finish, finish.join(" · ")].includes(reference)) finish.push(reference);

  return { title, finish: finish.join(" · ") };
}

// Garder les noms des modèles distincts. Un nom commun peut être placé
// en tête si chaque choix reste identifiable par sa finition ou sa référence.
function sharedTitle(items: Line[]) {
  if (items.length < 2) return "";
  const names = items.map((i) => nameParts(i.name, i.manualRef));
  const title = names[0].title;

  return names.every((n) => n.title === title && n.finish) &&
    new Set(names.map((n) => n.finish)).size === items.length ? title : "";
}

function description(line: Line) {
  const [first, ...rest] = line.detail.trim().split(/\r?\n/);
  const { title, finish } = nameParts(line.name, line.manualRef);

  return [line.name, title, finish, line.manualRef].includes(first.trim())
    ? rest.join("\n").trim() : line.detail.trim();
}

function ProductName({ line, detail = false, grouped = false }: { line: Line; detail?: boolean; grouped?: boolean }) {
  const { lang } = useT();
  const { title, finish } = nameParts(line.name, line.manualRef);
  const caption = [finish, manualCaption({ manualDelivery: line.manualDelivery }, lang)].filter(Boolean).join(" · ");
  const note = detail && description(line);
  return (
    <>
      <span className="cp-title">{grouped ? caption : title}</span>
      {!grouped && caption && <small className="cp-finish">{caption}</small>}
      {note && <small className="preline">{note}</small>}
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

/** Précision repliée sous une valeur, lisible au doigt (constat 15). */
function More({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="cp-more-info">
      <summary>{label}</summary>
      <p>{children}</p>
    </details>
  );
}

/** Première phrase, puis les suivantes ; `rest` vide si une seule phrase. */
export function splitFirstSentence(text: string) {
  const [first, ...rest] = text.trim().split(/(?<=[.!?])\s+/);
  return { first: first ?? "", rest: rest.join(" ") };
}
function FirstSentence({ text, more }: { text: string; more: string }) {
  const { first, rest } = splitFirstSentence(text);
  return (
    <>
      {first}
      {rest && <More label={more}>{rest}</More>}
    </>
  );
}

/**
 * Vignette d'un produit ; un clic l'agrandit (Cyril, 05/12/2026). Dans une
 * alternative, la vignette est dans le libellé du choix : le clic agrandit
 * sans changer le choix.
 */
function Photo({ l, onZoom }: { l: Line; onZoom: (z: Zoom) => void }) {
  const { t } = useT();
  const src = l.manualPhoto || safeImage(l.image);

  if (!src) return <ManualVisual line={l} className="cp-photo" />;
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

// Garder toutes les propositions dans le HTML, même sans JavaScript.
// Le navigateur charge les contrôles si le devis contient des alternatives.
const RadioGroup = import.meta.env?.SSR ? ServerRadio.RadioGroup : lazy(() => import("./ui/radio-group").then((m) => ({ default: m.RadioGroup })));
const RadioGroupItem = import.meta.env?.SSR ? ServerRadio.RadioGroupItem : lazy(() => import("./ui/radio-group").then((m) => ({ default: m.RadioGroupItem })));

// Garder le formulaire dans le HTML, sans charger la recherche d’adresse
// sur les propositions qui n’ont pas besoin d’une adresse de livraison.
const OrderAddressFields = import.meta.env?.SSR ? ServerAddress.OrderAddressFields
  : lazy(() => import("./quote/OrderAddressFields").then((m) => ({ default: m.OrderAddressFields })));
const PhotoZoom = lazy(() => import("./catalog/ProposalLightbox"));

/** Virement de l'acompte : montant, compte, communication structurée (constat 3). */
type PayTransfer = {
  name: string;
  iban: string;
  bic: string;
  amount: number;
  label: string;
  reference: string;
  qr: string | null;
};

function PayBlock({ transfer, confirmed }: { transfer: PayTransfer; confirmed: boolean }) {
  const { t, money } = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transfer.reference);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {}
  };
  const amount = { amount: money(transfer.amount), label: transfer.label.toLowerCase() };
  return (
    <div className={`sign-pay${transfer.qr ? "" : " is-plain"}`}>
      {transfer.qr && (
        <div className="sign-pay-qr" aria-hidden="true" dangerouslySetInnerHTML={{ __html: transfer.qr }} />
      )}
      <div>
        <p className="sign-pay-title">
          {confirmed
            ? t("Virez {amount} ({label}) pour lancer la commande.", amount)
            : t("{amount} ({label}) à virer dès que la commande est confirmée.", amount)}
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
          <dd className="sign-pay-ref">
            <span>{transfer.reference}</span>
            <button type="button" className="button sign-pay-copy" onClick={copy}>
              {copied ? t("Copiée") : t("Copier")}
            </button>
          </dd>
        </dl>
        {transfer.qr && (
          <p className="sign-pay-note">{t("Scannez le QR code avec votre application bancaire.")}</p>
        )}
      </div>
    </div>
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
  termsHref = null,
  decision = null,
  error,
  errorVars,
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
  /** Virement de l'acompte au bureau, dès l'accord ; QR une fois la commande confirmée. */
  transfer?: PayTransfer | null;
  /** Conditions essentielles encore à confirmer : accord de principe seulement (constat 29). */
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
  /** Variables du refus (montant, condition qui manque). */
  errorVars?: Vars;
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
  const refusal = error ? t(error, errorVars) : "";
  const [picked, setChoices] = useState<Choices>(() => initialChoices(state));
  const choices = decision?.choices ?? picked;
  const locked = Boolean(decision);
  const principleOnly = !locked && missing.length > 0;
  const acceptCheck = useVerification(errorField, refusal);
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
    if (window.matchMedia(`(min-width: ${jeton("--rupture-1024")})`).matches && summary.current)
      summary.current.open = true;
  }, []);
  const banner = useRef<HTMLParagraphElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const codeCheck = useVerification(errorField === "code" ? "code" : null, refusal);
  useEffect(() => {
    if (!pending) return;
    setEditing(false);
    codeInput.current?.focus();
  }, [pending]);
  const location = useLocation();
  const addressEndpoint = `${location.pathname.replace(/\/$/, "")}/adresses`;
  const wasLocked = useRef(locked);
  useEffect(() => {
    if (locked && !wasLocked.current) {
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
    : s.pdfPriceMode ?? (consumer ? "tvac" : "htva");
  return (
    <PriceModeContext.Provider value={{ mode: priceMode, measureMode: s.pdfPriceMode }}>
    <div className={`cp${decision && !showSigned ? " is-signed" : ""}`}>
      <div className="cp-top">
      <div className="cp-main">
        {decision && (
          <div className="cp-accepted" role="status" tabIndex={-1} ref={banner}>
            <SignCard
              title={s.project}
              subtitle={`${number} · ${money(f.gross)}${s.vatFranchise ? "" : ` ${t("TVAC")}`}`}
              sellerSigned={Boolean(decision.confirmedAt)}
            >
              {transfer ? (
                <PayBlock transfer={transfer} confirmed={Boolean(decision.confirmedAt)} />
              ) : firstPayment && (
                <p className="sign-next">
                  {t("Prochaine étape : {step}, {amount}.", {
                    step: firstPayment.label.toLowerCase(),
                    amount: money(firstPayment.amount) + (s.vatFranchise ? "" : ` ${t("TVAC")}`),
                  })}{" "}
                  {decision.confirmedAt
                    ? t("Votre architecte vous indique où le verser.")
                    : t("Votre architecte vous indique où le verser en confirmant la commande.")}
                </p>
              )}
              <p className="sign-links">
                {pdfHref && <a className="button sign-receipt" href={pdfHref} download>
                  {t("Exemplaire signé (PDF)")}
                </a>}
                <Button variant="link" type="button" onClick={() => setShowSigned((v) => !v)}>
                  {showSigned ? t("Masquer le détail") : t("Voir le détail")}
                </Button>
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
            {number} · {t("version R{n}", { n: publishedNumber })}
            {issuedAt && <> · {longDate(issuedAt)}</>}
          </p>
        </header>

        {quoteSections(s).map((section, i, all) => (
          <section key={section.id} className="cp-section cp-room">
            <h2 className="cp-room-head">
              {all.length > 1 && <span className="cp-room-n">{i + 1}</span>}
              {section.title}
            </h2>
            {section.groups.map((g) => {
              const chosen = chosenItem(g);
              const heading = sharedTitle(g.items);
              const note = description(chosen);
              const opts = optionsOf(s, g.id).filter((e) => !e.deliveryFee);
              return (
                <article key={g.id} className="cp-product">
                  {g.items.length > 1 ? (
                    <Suspense fallback={<p role="status">{t("Chargement…")}</p>}>
                      <RadioGroup
                        asChild
                        className="gap-0"
                        name={`g-${g.id}`}
                        value={g.selected}
                        disabled={locked}
                        onValueChange={(id) =>
                          setChoices((c) => ({
                            ...c,
                            groups: { ...c.groups, [g.id]: id },
                          }))
                        }
                      >
                        <fieldset className="cp-choices">
                          <legend>
                            {heading && <strong className="block text-sm text-foreground wrap-anywhere">{heading}</strong>}
                            {locked ? t("Votre variante") : t("Choisissez une seule variante")}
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
                              <Fragment key={item.id}>
                                <label
                                  className={`cp-line cp-choice${item.id === g.selected ? " is-on" : ""}`}
                                >
                                  <RadioGroupItem value={item.id} />
                                  <Photo l={item} onZoom={setZoom} />
                                  <span className="cp-body">
                                    <span className="cp-name">
                                      <ProductName line={item} grouped={!!heading} />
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
                                {item.id === g.selected && note && <Detail text={note} />}
                              </Fragment>
                            );
                          })}
                        </fieldset>
                      </RadioGroup>
                    </Suspense>
                  ) : (
                    <div className="cp-line">
                      <Photo l={chosen} onZoom={setZoom} />
                      <span className="cp-body">
                        <span className="cp-name">
                          <ProductName line={chosen} />
                          <LotParts l={chosen} />
                        </span>
                        <Price l={chosen} />
                      </span>
                    </div>
                  )}
                  {g.items.length === 1 && note && <Detail text={note} />}
                  {opts.length > 0 && (
                    <p className="cp-options-head">
                      {locked ? t("En option") : t("Options facultatives")}
                    </p>
                  )}
                  {opts.map((o) => (
                    <label key={o.id} className={`cp-line cp-option${o.selected ? " is-on" : ""}`}>
                      <Checkbox
                        checked={o.selected}
                        disabled={locked}
                        onCheckedChange={(checked) =>
                          setChoices((c) => ({
                            ...c,
                            options: { ...c.options, [o.id]: checked === true },
                          }))
                        }
                      />
                      <Photo l={o} onZoom={setZoom} />
                      <span className="cp-body">
                        <span className="cp-name">
                          <ProductName line={o} detail={!o.image} />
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
                  <Photo l={e} onZoom={setZoom} />
                  <span className="cp-body">
                    <span className="cp-name"><ProductName line={e} detail /></span>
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
            {/* Audit architecte du 12/12/2026 : le délai figé avec la révision,
                en semaines, le même que sur le PDF ; jamais une date calculée
                le jour où le client ouvre la page. */}
            {(s.leadText || estimate) && (
              <>
                <dt>{t("Délai estimé")}</dt>
                <dd>
                  <FirstSentence
                    text={s.leadText || clientLeadText(estimate, s.language)}
                    more={t("Comment c'est calculé ?")}
                  />
                </dd>
              </>
            )}
            <dt>{t("Livraison souhaitée")}</dt>
            <dd>
              {s.delivery}
              <More label={t("Est-ce garanti ?")}>{t(DELIVERY_WISH_NOTE)}</More>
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
          {pdfHref && <a className="button" href={pdfHref} download>
            {t("Télécharger le PDF")}
          </a>}
        </section>

      </div>
      {/* Carte d'accord (constat 8) : le total, la validité dite une seule
          fois, « Accepter » et la remarque. À droite du devis sur grand écran,
          en bas sur téléphone. */}
      <aside className="cp-total">
        <details ref={summary} aria-live="polite">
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
            ) : s.pdfPriceMode !== "tvac" && (
              <div>
                <span>{t("Total HTVA")}</span>
                <span>{money(f.net)}</span>
              </div>
            )}
            {f.taxLines.map((tl) => (
              <div key={tl.rate}>
                <span>{s.pdfPriceMode === "tvac" ? t("Dont TVA à {n} %", { n: tl.rate }) : t("TVA {n} %", { n: tl.rate })}</span>
                <span>{money(tl.amount)}</span>
              </div>
            ))}
            {schedule.map((st) => (
              <div key={st.label}>
                <span>{st.label}</span>
                <span>{money(st.amount)}</span>
              </div>
            ))}
          </div>
        </details>
        {!locked && (
          <div className="cp-deal">
            {!principleOnly && (
              <a
                className="cp-to-accept"
                href="#accepter"
                onClick={(e) => {
                  if (
                    summary.current &&
                    !window.matchMedia(`(min-width: ${jeton("--rupture-1024")})`).matches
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
                {t("Accepter")}
              </a>
            )}
            <a
              className="cp-to-feedback"
              href="#remarques"
              onClick={() => {
                setFeedbackOpen(true);
                if (
                  summary.current &&
                  !window.matchMedia(`(min-width: ${jeton("--rupture-1024")})`).matches
                )
                  summary.current.open = false;
              }}
            >
              {t("Envoyer une remarque")}
            </a>
            <p className="cp-until">
              {t("Prix garantis jusqu'au {date}", { date: longDate(expiresAt) })}
            </p>
          </div>
        )}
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
            <h2>{t("Envoyer une remarque")}</h2>
            <span className="cp-feedback-hint" role="status">
              {feedback
                ? t("Envoyée le {date}.", { date: stamp(feedback.at) })
                : t("Sans engagement : vos choix partent avec.")}
            </span>
          </summary>
          <Form method="post" className="cp-form" key={feedback?.at ?? "new"}>
            <input type="hidden" name="choices" value={JSON.stringify(choices)} />
            <div className="cp-names">
              <label>
                {t("Prénom")}
                <Input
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
                <Input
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
                {t("Votre remarque")}{" "}
                <span className="field-optional">{t("facultatif")}</span>
              </span>
              <Textarea name="message" rows={4} maxLength={2000} />
            </label>
            {feedbackError && (
              <p role="alert" className="error">
                {t(feedbackError)}
              </p>
            )}
            <Button variant="secondary"
              name="intent"
              value="feedback"
              disabled={busy}
              aria-busy={sending === "feedback" || undefined}
            >
              {sending === "feedback" ? t("Envoi…") : t("Envoyer la remarque")}
            </Button>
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
                link: (
                  <a href="#remarques" onClick={() => setFeedbackOpen(true)}>
                    « {t("Envoyer une remarque")} »
                  </a>
                ),
              };
              return missing.length > 1
                ? tx("Pas encore une offre ferme : {missing} restent à confirmer. Si elle vous convient, dites-le avec {link}. Votre architecte vous enverra la version à accepter.", vars)
                : tx("Pas encore une offre ferme : {missing} reste à confirmer. Si elle vous convient, dites-le avec {link}. Votre architecte vous enverra la version à accepter.", vars);
            })()}
          </p>
        </section>
      )}

      {!locked && !principleOnly && !confirmTo && (
        <section className="cp-section cp-accept" id="accepter">
          <h2>{t("Accepter la proposition")}</h2>
          <p className="cp-note">
            {tx(
              "Pour accepter en ligne, il faut votre adresse e-mail. Demandez à votre architecte de l’ajouter, ou dites que la proposition vous convient avec {link}.",
              {
                link: (
                  <a href="#remarques" onClick={() => setFeedbackOpen(true)}>
                    « {t("Envoyer une remarque")} »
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
          <p className="cp-step">{t("Étape 1 sur 2 : votre signature, puis celle de votre architecte.")}</p>
          <div className="cp-sign">
            {pending && !editing ? (
              <Form method="post" className="sign-code" {...codeCheck.props}>
                <Champ
                  label={t("Code reçu par e-mail")}
                  requis
                  erreur={codeCheck.erreurs.code}
                  aide={t("Envoyé à {to}, valable jusqu’à {time}.", {
                    to: pending.sentTo,
                    time: new Date(pending.expiresAt).toLocaleTimeString(s.language === "fr" ? "fr-BE" : s.language === "nl" ? "nl-BE" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" }),
                  })}
                >
                  <Input
                    ref={codeInput}
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9 ]{6,7}"
                    maxLength={7}
                    required
                    placeholder="123 456"
                    data-requis={t("Code à 6 chiffres reçu par e-mail.")}
                    data-format={t("Code à 6 chiffres reçu par e-mail.")}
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
                  {refusal && !errorField && (
                    <p role="alert" className="error sign-message">
                      {refusal}
                    </p>
                  )}
                </div>
                <p className="sign-links">
                  <Button variant="link" name="intent" value="resend" formNoValidate disabled={busy}>
                    {sending === "resend" ? t("Envoi…") : t("Renvoyer un code")}
                  </Button>
                  <Button variant="link" type="button" onClick={() => setEditing(true)}>
                    {t("Modifier mes informations")}
                  </Button>
                </p>
              </Form>
            ) : (
              <p className="sign-hint">
                {t("Un code de confirmation part à {to}.", { to: confirmTo })}
              </p>
            )}
          </div>
          {(!pending || editing) && (
          <Form method="post" className="cp-form" {...acceptCheck.props}>
            <input type="hidden" name="choices" value={JSON.stringify(choices)} />
            <div className="cp-names">
              <Champ label={t("Prénom")} requis erreur={acceptCheck.erreurs.firstName}>
                <Input
                  name="firstName"
                  autoComplete="given-name"
                  required
                  maxLength={80}
                  defaultValue={s.firstName || ""}
                  data-requis={t("Indiquez votre prénom.")}
                />
              </Champ>
              <Champ label={t("Nom")} requis erreur={acceptCheck.erreurs.lastName}>
                <Input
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
              <Suspense fallback={<p role="status">{t("Chargement…")}</p>}>
                <OrderAddressFields
                  errors={acceptCheck.erreurs}
                  intro={t("Où livrer ? Votre architecte vous appelle pour fixer le jour.")}
                  endpoint={addressEndpoint}
                  defaults={s.shipping}
                />
              </Suspense>
            )}
            <label>
              <span className="field-label">
                {t("Votre remarque")}{" "}
                <span className="field-optional">{t("facultatif")}</span>
              </span>
              <Textarea name="remark" rows={3} maxLength={2000} />
            </label>
            <label className="cp-agree">
              <Checkbox
                name="terms"
                required
                checked={terms}
                onCheckedChange={(checked) => setTerms(checked === true)}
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
              <Checkbox
                name="firm"
                required
                checked={firm}
                onCheckedChange={(checked) => setFirm(checked === true)}
              />
              <span>
                {consumer
                  ? t("Je confirme ma commande. Je sais que les articles fabriqués à ma demande (sur mesure, tissu ou finition choisis) ne peuvent être ni annulés ni repris.")
                  : t("Je confirme que ma commande est ferme et ne peut être ni annulée ni modifiée.")}
              </span>
            </label>
            {consumer && (
              <p className="muted">
                {t("Autres articles : 14 jours après la livraison pour vous rétracter, par écrit à votre architecte ; retour à vos frais.")}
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
              {refusal && !errorField ? (
                <p role="alert" className="error sign-message">
                  {refusal}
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

      {zoom && <Suspense fallback={null}><PhotoZoom {...zoom} onClose={() => setZoom(null)} /></Suspense>}
    </div>
    </PriceModeContext.Provider>
  );
}
