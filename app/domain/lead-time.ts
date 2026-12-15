/**
 * Délais affichés dans l'outil pro.
 *
 * - Délai publié par la marque, référence par référence, posé par
 *   l'importateur sur la fiche Shopify (`custom.lead_time`) : « Délai marque :
 *   4-5 semaines ». Seulement pour les marques de BRAND_SOURCED_LEAD_TIMES
 *   (Cyril, 05/12/2026).
 * - À défaut, le délai habituel de la marque (page Marques, sinon
 *   DEFAULT_LEAD_TIMES), marqué « estimation » (Cyril, 11/12/2026, choix
 *   « Délai habituel en secours », qui remplace la règle du 05/12 « rien
 *   d'autre que le délai publié »).
 * - Sinon, rien. Jamais d'« En stock ».
 */
import { INTL, translate, type Lang } from "../i18n/core";
import {
  addWorkingDays,
  formatLeadTime,
  parseLeadTime,
  type LeadTime,
} from "./dashboard";
import { selectedLines, type QuoteState } from "./quote";

/**
 * Marques dont le délai de la fiche vient d'un document de la marque, lu par
 * l'importateur (mikado-importer, docs/LEAD_TIMES.md) :
 * - HKliving : portail B2B (« In stock », « Production time », date prévue) ;
 * - Fermob : fichier Info Dispo (classes de délai par référence couleur).
 * Une marque s'ajoute ici quand l'importateur pose ses délais depuis sa source.
 */
export const BRAND_SOURCED_LEAD_TIMES = new Set(["HKliving", "Fermob"]);

/** Libellé d'une estimation par le délai habituel de la marque. */
export const ESTIMATE_PREFIX = "Estimation : ";

/** Délai d'un produit : publié par la marque, ou délai habituel en estimation. */
export type ProductLead = { time: LeadTime; estimated: boolean; vendor: string };

export function productLead(
  raw: string | null | undefined,
  vendor: string | null | undefined,
  usual: string | null | undefined = null,
  sourced: ReadonlySet<string> = BRAND_SOURCED_LEAD_TIMES,
): ProductLead | null {
  if (!vendor) return null;
  const own = sourced.has(vendor) ? parseLeadTime(raw) : null;
  if (own) return { time: own, estimated: false, vendor };
  const est = parseLeadTime(usual);
  return est ? { time: est, estimated: true, vendor } : null;
}

export function leadLabel(l: ProductLead | null): string | null {
  if (!l) return null;
  return l.estimated
    ? `${ESTIMATE_PREFIX}${l.time.text}`
    : `Délai marque : ${l.time.text}`;
}

export function leadTimeLabel(
  raw: string | null | undefined,
  vendor: string | null | undefined,
  sourced: ReadonlySet<string> = BRAND_SOURCED_LEAD_TIMES,
  usual: string | null | undefined = null,
): string | null {
  return leadLabel(productLead(raw, vendor, usual, sourced));
}

/** Délai habituel de chaque marque : réglage de la page Marques, sinon la liste par défaut. */
export function usualLeadTimes(
  settings: { vendor: string; leadTime: string | null }[],
  defaults: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [vendor, t] of Object.entries(defaults)) out[vendor] = formatLeadTime(t);
  for (const s of settings) {
    const t = s.leadTime?.trim();
    if (t) out[s.vendor] = formatLeadTime(t);
  }
  return out;
}

/**
 * Livraison estimée d'un devis : le délai le plus long de ses produits
 * retenus, compté en jours ouvrés depuis aujourd'hui (date de commande
 * supposée). « Sur demande » l'emporte : pas de date.
 */
/**
 * Jours ouvrés ajoutés au délai de la marque (audit architecte du 12/12/2026) :
 * le délai de la marque court jusqu'au showroom ; s'y ajoutent l'acompte du
 * client, la commande chez la marque et la livraison chez le client.
 */
export const HANDLING_DAYS = { min: 5, max: 10 };

export type DeliveryEstimate =
  | {
      kind: "dates";
      from: string;
      to: string;
      /** Jours ouvrés depuis la commande, livraison comprise. */
      min: number;
      max: number;
      /** Délai qui fixe la date, et sa marque. */
      text: string;
      vendor: string;
      /** Le délai qui fixe la date est une estimation (délai habituel). */
      estimated: boolean;
      /** Au moins un délai retenu est une estimation. */
      anyEstimated: boolean;
      /** Produits du catalogue retenus sans délai connu. */
      missing: number;
    }
  | { kind: "onRequest"; vendor: string; missing: number };

export function deliveryEstimate(
  leads: (ProductLead | null)[],
  today: Date,
): DeliveryEstimate | null {
  const missing = leads.filter((l) => !l).length;
  const known = leads.filter((l): l is ProductLead => !!l);
  if (!known.length) return null;
  const onRequest = known.find((l) => l.time.kind === "onRequest");
  if (onRequest) return { kind: "onRequest", vendor: onRequest.vendor, missing };
  let best: ProductLead | null = null;
  for (const l of known) {
    if (l.time.kind !== "days") continue;
    const b = best?.time;
    if (
      !b ||
      b.kind !== "days" ||
      l.time.max > b.max ||
      (l.time.max === b.max && l.time.min > b.min) ||
      // À délai égal, le délai publié l'emporte sur l'estimation.
      (l.time.max === b.max && l.time.min === b.min && best!.estimated && !l.estimated)
    )
      best = l;
  }
  if (!best || best.time.kind !== "days") return null;
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return {
    kind: "dates",
    from: day(addWorkingDays(today, best.time.min + HANDLING_DAYS.min)),
    to: day(addWorkingDays(today, best.time.max + HANDLING_DAYS.max)),
    min: best.time.min + HANDLING_DAYS.min,
    max: best.time.max + HANDLING_DAYS.max,
    text: best.time.text,
    vendor: best.vendor,
    estimated: best.estimated,
    anyEstimated: known.some((l) => l.estimated),
    missing,
  };
}

/** Livraison estimée d'un devis : ses produits du catalogue retenus, un par variante. */
export function quoteDelivery(
  state: QuoteState,
  leads: Record<string, ProductLead | null>,
  today: Date,
): DeliveryEstimate | null {
  const keys = new Set(
    selectedLines(state)
      .map((l) => l.variantId || l.sku)
      .filter((k) => k && k in leads),
  );
  return deliveryEstimate([...keys].map((k) => leads[k] ?? null), today);
}

const longFormat = (lang: Lang) =>
  new Intl.DateTimeFormat(INTL[lang], {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** « entre le 5 et le 19 janvier 2027 », « le 5 janvier 2027 », dans la langue donnée. */
export function deliveryWindow(from: string, to: string, lang: Lang = "fr") {
  const LONG = longFormat(lang);
  const a = new Date(`${from}T00:00:00Z`),
    b = new Date(`${to}T00:00:00Z`);
  if (from === to) return translate(lang, "le {date}", { date: LONG.format(b) });
  const sameMonth =
    a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const start = sameMonth
    ? String(a.getUTCDate())
    : a.getUTCFullYear() === b.getUTCFullYear()
      ? LONG.format(a).replace(/\s\d{4}$/, "")
      : LONG.format(a);
  return translate(lang, "entre le {start} et le {end}", { start, end: LONG.format(b) });
}

/**
 * Délai à imprimer pour le client, figé avec la révision : en semaines, jamais
 * une date (la date dépend du jour où le client paie son acompte), et « à
 * confirmer » dès qu'un produit retenu n'a pas de délai connu.
 */
export function clientLeadText(d: DeliveryEstimate | null, lang: Lang = "fr"): string {
  const t = (src: string, v?: Record<string, string | number>) => translate(lang, src, v);
  if (!d || d.kind === "onRequest" || d.missing > 0)
    return t("À confirmer à la commande, selon les délais des fabricants.");
  const weeks = (n: number) => Math.max(1, Math.ceil(n / 5));
  const a = weeks(d.min),
    b = weeks(d.max);
  const span =
    a === b
      ? b > 1
        ? t("{n} semaines", { n: b })
        : t("{n} semaine", { n: b })
      : t("{a} à {b} semaines", { a, b });
  return t(
    "Environ {span} après l'acompte, livraison comprise. Estimation selon les délais habituels des fabricants, confirmée à la commande.",
    { span },
  );
}
