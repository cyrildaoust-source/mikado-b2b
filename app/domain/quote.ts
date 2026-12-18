import { z } from "zod";
import { percentOf, rateText, remainingPercent } from "./percentage";
import { expandLine } from "./lot";
import { LANGS, translate, type Lang } from "../i18n/core";
export { expandLine, isLot } from "./lot";
import { renameKeys } from "./legacy-keys";
import { dashed, money } from "./format";
import { LINE_PRICE_MAX, manualFields, measure, normalizeManualFields } from "./manual-fields";

export {
  LINE_PRICE_MAX, MAX_AREA_HUNDREDTHS, MANUAL_PHOTO_MAX, MANUAL_PHOTO_SIDE,
  manualPhotoSchema, manualColorSchema,
} from "./manual-fields";
export { commercialStatus } from "./quote-status";
export { dashed, money };
const text = z.string().max(4000);
/** Plafond des totaux ; la livraison calculée en % le suit (constat 14, 15/12/2026). */
export const TOTAL_MAX = 1000000000000;
export const TOTAL_TOO_BIG = "Le total du devis dépasserait 10 000 000 000 €.";
export const PRICE_TOO_BIG = "Prix maximal : 1 000 000 €.";
const cent = z.number().int().min(0).max(TOTAL_MAX);
export const addressSchema = z.object({
  address1: text.default(""),
  address2: text.default(""),
  city: text.default(""),
  zip: text.default(""),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .default("BE"),
  company: text.default(""),
  firstName: text.default(""),
  lastName: text.default(""),
});
/** Modes de paiement d'un devis. */
export const PAYMENT_MODES = ["legacy", "unspecified", "cash", "deposit", "installments", "full", "custom"] as const;
const knows = z.enum(["unknown", "yes", "no"]).default("unknown");
export const accessSchema = z.object({
  floor: z.string().max(40).default(""),
  lift: knows,
  hoist: knows,
  parking: z.string().max(300).default(""),
  hours: z.string().max(300).default(""),
  notes: z.string().max(1000).default(""),
});
export type DeliveryAccess = z.infer<typeof accessSchema>;
export function accessLines(a: DeliveryAccess | undefined, lang: Lang = "fr"): string[] {
  if (!a) return [];
  const t = (src: string, v?: Record<string, string>) => translate(lang, src, v);
  const yn = (v: string, yes: string, no: string) => (v === "yes" ? t(yes) : v === "no" ? t(no) : "");
  return [
    a.floor.trim() && t("Étage : {v}", { v: a.floor.trim() }),
    yn(a.lift, "Ascenseur : oui", "Ascenseur : non"),
    yn(a.hoist, "Monte-meubles : nécessaire", "Monte-meubles : non nécessaire"),
    a.parking.trim() && t("Stationnement : {v}", { v: a.parking.trim() }),
    a.hours.trim() && t("Horaires : {v}", { v: a.hours.trim() }),
    a.notes.trim(),
  ].filter((l): l is string => Boolean(l));
}
export function accessMissing(s: {
  access?: DeliveryAccess;
  extras: { selected: boolean; deliveryFee?: boolean }[];
}): string[] {
  if (!s.extras.some((e) => e.selected && e.deliveryFee)) return [];
  const a = s.access;
  const out: string[] = [];
  if (!a?.floor.trim()) out.push("l'étage");
  if (!a || a.lift === "unknown") out.push("l'ascenseur");
  return out;
}

// Conserver le tarif saisi évite de le reconstituer à partir d'un total arrondi.
// Seuls les anciens métrages, sans unité explicite, n'ont pas de choix d'affichage.
const areaPricing = measure.extend({ unitCents: cent }).transform((value) =>
  value.unit && value.show === undefined ? { ...value, show: false } : value,
);
const fixedAmount = z.object({
  areaPricing: areaPricing.optional(),
  price: z.number().int().min(0).max(LINE_PRICE_MAX),
  manualGross: cent.optional(),
  qty: z.number().int().min(1).max(10000),
  discount: z.number().min(0).max(100),
});
/** Désignation d'un produit : le tiret sépare le produit et sa finition, partout
 *  (Cyril, 04/12/2026). Shopify écrit « Chaise - Chêne / Noir » pour une variante
 *  à deux options ; on garde « Chaise - Chêne - Noir ». Une barre sans espaces
 *  (« 80/120 cm ») ne change pas. « Default Title », le nom que Shopify donne à
 *  un produit sans finition, n'est pas une finition : il disparaît (Cyril,
 *  06/12/2026, « Suspension Luce Cilindrica S2 - Default Title »). */
const baseLine = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1, "La désignation est obligatoire.").max(250).transform(dashed),
  sku: z.string().max(150).default(""),
  detail: z.string().max(100000).default(""),
  variantId: z
    .string()
    .regex(/^gid:\/\/shopify\/ProductVariant\/\d+$/)
    .nullable()
    .default(null),
  image: z.string().max(2000).default(""),
  qty: z.number().int().min(1).max(10000),
  price: z.number().int().min(0).max(LINE_PRICE_MAX),
  discount: z.number().min(0).max(100),
  taxable: z.boolean().default(true),
  requiresShipping: z.boolean().default(true),
  vatRate: z.number().min(0).max(100).nullable().default(null),
  priceConfirmed: z.boolean().default(true),
  // TVAc unitaire réellement saisi, distinct du prix source de Shopify.
  manualGross: cent.optional(),
  sourcePrice: cent.nullable().default(null),
  sourceIncludesTax: z.boolean().default(false),
  deliveryFee: z.boolean().optional(),
  chargePercent: z.number().min(0).max(100).nullable().default(null),
  stashedFixedAmount: fixedAmount.optional(),
  sourceVatRate: z.number().min(0).max(100).nullable().default(null),
  fromShopGrossPrice: z.boolean().optional(),
  family: z.string().max(150).optional(),
  vendor: z.string().max(250).optional(),
});
export const partSchema = baseLine;

export const lineSchema = baseLine.extend({
  parts: z.array(baseLine).min(1).max(20).optional(),
});

// Le coût HTVA est propre au devis interne, jamais à une fiche du catalogue.
const quotePart = baseLine.extend({
  ...manualFields,
  areaPricing: areaPricing.optional(),
});

const priceRequired = "Renseignez le prix des lignes en attente avant de continuer.";
const notPending = (line: { pendingQuote?: boolean }) => !line.pendingQuote;
const quoteLineFields = quotePart.extend({
  parts: z.array(quotePart.refine(notPending, priceRequired).transform(normalizeManualFields)).min(1).max(20).optional(),
});

export function canAwaitQuote(line: z.infer<typeof quoteLineFields>) {
  return !line.variantId && line.sourcePrice === null && !line.parts && !line.deliveryFee &&
    line.chargePercent === null && !line.stashedFixedAmount;
}

export const quoteLineSchema = quoteLineFields
  .refine((line) => !line.pendingQuote || canAwaitQuote(line), priceRequired)
  .transform(normalizeManualFields);

const quoteWithCurrentKeys = (project: z.ZodString) => z
  .object({
    schemaVersion: z.union([z.literal(1), z.literal(2)]).default(1),
    language: z.enum(LANGS).default("fr"),
    taxPolicy: z.enum(["historical", "BE21"]).default("historical"),
    payment: z.enum(PAYMENT_MODES).default("legacy"),
    project,
    client: z.string().max(150),
    contact: z.string().max(150),
    email: z.union([z.literal(""), z.string().email()]),
    phone: z.string().max(40).default(""),
    customerId: z
      .string()
      .regex(/^gid:\/\/shopify\/Customer\/\d+$/)
      .nullable(),
    customerVat: z.string().max(100).default(""),
    firstName: z.string().max(150).default(""),
    lastName: z.string().max(150).default(""),
    company: z.string().max(150).default(""),
    shipping: addressSchema,
    billing: addressSchema,
    billingSame: z.boolean(),
    hideDiscounts: z.boolean().default(false),
    vatFranchise: z.boolean().default(false),
    pdfPriceMode: z.enum(["htva", "tvac"]).optional(),
    leadText: z.string().max(300).default(""),
    validity: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    terms: text,
    depositPercent: z.number().min(0).max(100).nullable().default(null),
    delivery: text,
    access: accessSchema.prefault({}),
    note: text,
    currency: z.literal("EUR"),
    taxesIncluded: z.boolean(),
    groups: z
      .array(
        z.object({
          id: z.string().min(1).max(100),
          section: z.string().max(150),
          sectionId: z.string().max(100).default(""),
          selected: z.string(),
          syncQty: z.boolean().default(true),
          items: z.array(quoteLineSchema).min(1).max(20),
        }),
      )
      .max(200),
    rooms: z
      .array(z.object({
        id: z.string().min(1).max(100),
        title: z.string().max(150),
        cover: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).optional(),
      }))
      .max(50)
      .optional(),
    extras: z
      .array(
        quoteLineFields.extend({
          selected: z.boolean(),
          parent: z.string().max(100).optional(),
          // Prix calculé (livraison en %) : plafond des totaux ; prix saisi :
          // plafond d'une ligne, vérifié plus bas.
          price: cent,
        }).refine(notPending, priceRequired).transform(normalizeManualFields),
      )
      .max(100),
  })
  .superRefine((s, ctx) => {
    if (
      s.taxPolicy === "BE21" &&
      [...s.groups.flatMap((g) => g.items.flatMap(expandLine)), ...s.extras].some(
        (l) => !l.taxable || l.vatRate !== 21,
      )
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Ce devis utilise une TVA de 21 %. Vérifiez les articles incompatibles avec ce régime.",
      });
    if (s.payment === "deposit" && s.depositPercent === null)
      ctx.addIssue({
        code: "custom",
        message: "Indiquez le pourcentage de l’acompte.",
      });
    const ids = new Set<string>(),
      groups = new Set<string>();
    for (const [index, g] of s.groups.entries()) {
      const pending = g.items.findIndex((i) => i.pendingQuote);
      if (pending >= 0 && (s.schemaVersion !== 2 || g.items.length > 1 || s.extras.some((e) => e.parent === g.id)))
        ctx.addIssue({ code: "custom", path: ["groups", index, "items", pending], message: priceRequired });
      if (groups.has(g.id))
        ctx.addIssue({
          code: "custom",
          message: "Identifiant de groupe dupliqué.",
        });
      groups.add(g.id);
      if (!g.items.some((i) => i.id === g.selected))
        ctx.addIssue({
          code: "custom",
          message: "Une sélection est manquante.",
        });
      if (
        s.schemaVersion === 2 &&
        g.syncQty &&
        g.items.some((i) => i.qty !== g.items[0].qty)
      )
        ctx.addIssue({
          code: "custom",
          message: "Les quantités liées doivent être identiques.",
        });
      for (const i of g.items.flatMap((i) => [i, ...(i.parts ?? [])])) {
        if (ids.has(i.id))
          ctx.addIssue({
            code: "custom",
            message: "Identifiant de ligne dupliqué.",
          });
        ids.add(i.id);
      }
    }
    for (const e of s.extras) {
      if (ids.has(e.id))
        ctx.addIssue({
          code: "custom",
          message: "Identifiant de ligne dupliqué.",
        });
      ids.add(e.id);
    }
    s.extras.forEach((e, index) => {
      if (e.chargePercent === null && e.price > LINE_PRICE_MAX)
        ctx.addIssue({ code: "custom", path: ["extras", index, "price"], message: PRICE_TOO_BIG });
    });
    if (ids.size > 499)
      ctx.addIssue({
        code: "custom",
        message: "Maximum 499 propositions par devis.",
      });
    if (s.schemaVersion === 2 && s.taxesIncluded)
      ctx.addIssue({
        code: "custom",
        message: "Les nouveaux devis doivent être saisis HTVA.",
      });
    if (
      !Number.isFinite(Date.parse(s.validity)) ||
      new Date(s.validity).toISOString().slice(0, 10) !== s.validity
    )
      ctx.addIssue({ code: "custom", message: "Date de validité incorrecte." });
    // Une sélection manquante est déjà signalée : pas de total à calculer.
    if (s.groups.every((g) => g.items.some((i) => i.id === g.selected))) {
      const base = chargeBase(s);
      const total =
        s.groups.reduce((n, g) => n + lineTotal(g.items.find((i) => i.id === g.selected)!), 0) +
        s.extras
          .filter((e) => e.selected)
          .reduce(
            (n, e) => n + (e.chargePercent === null ? lineTotal(e) : percentOf(base(e), e.chargePercent)),
            0,
          );
      if (total > TOTAL_MAX) ctx.addIssue({ code: "custom", message: TOTAL_TOO_BIG });
    }
  })
  .transform((raw) => {
    const s = { ...raw, groups: raw.groups.map((g) => ({ ...g, items: g.items.map(syncLot) })) };
    const base = chargeBase(s);
    return {
      ...s,
      terms: paymentText(s.payment, s.depositPercent, s.terms, s.language),
      depositPercent:
        s.payment === "full"
          ? 100
          : s.payment === "installments"
            ? 30
            : ["cash", "unspecified"].includes(s.payment)
              ? null
              : s.depositPercent,
      extras: s.extras.map((e) =>
        e.chargePercent === null
          ? e
          : {
              ...e,
              name: e.deliveryFee ? deliveryFeeLabel(e.chargePercent, s.language) : e.name,
              variantId: null,
              qty: 1,
              discount: 0,
              price: percentOf(base(e), e.chargePercent),
              priceConfirmed: true,
            },
      ),
    };
  });
const schemaForProject = (project: z.ZodString) => z.preprocess(
  renameKeys({ exactGross: "fromShopGrossPrice", fixed: "stashedFixedAmount", serviceGross: "manualGross" }),
  quoteWithCurrentKeys(project),
);
export const quoteSchema = schemaForProject(z.string().min(1, "Le projet est obligatoire.").max(150));
// Entre l'effacement et la frappe du nouveau titre, les autres champs restent récupérables.
export const localDraftSchema = schemaForProject(z.string().max(150));

export type QuoteState = z.infer<typeof quoteSchema>;

/** Erreur de validation rattachée à sa ligne, avec un message français. */
export type QuoteIssue = { lineId: string | null; message: string };

/** Position dans un tableau, dans le chemin d'une erreur zod. */
const isIndex = (k: PropertyKey | undefined): k is number => Number.isInteger(k);

/**
 * Constat 14 : le message brut de Zod (« Too big: expected number… ») ne sort
 * plus. Chaque erreur est rattachée à la ligne en cause et dite en français ;
 * l'écran la traduit et la pose sous la ligne.
 */
export function quoteIssues(s: QuoteState, issues: readonly z.core.$ZodIssue[]): QuoteIssue[] {
  const seen = new Set<string>();
  return issues.flatMap((issue) => {
    const [where, a, b, c] = issue.path;
    let lineId: string | null = null;
    if (where === "groups" && isIndex(a) && b === "items" && isIndex(c))
      lineId = s.groups[a]?.items[c]?.id ?? null;
    if (where === "extras" && isIndex(a)) lineId = s.extras[a]?.id ?? null;
    const field = issue.path.at(-1);
    const big = issue.code === "too_big", small = issue.code === "too_small";
    const message =
      issue.code === "custom"
        ? issue.message
        : field === "qty" && big
          ? "Quantité maximale : 10 000."
          : field === "qty" && small
            ? "Quantité minimale : 1."
            : field === "price" && big
              ? PRICE_TOO_BIG
              : field === "price"
                ? "Le prix ne peut pas être négatif."
                : field === "discount"
                  ? "Remise entre 0 et 100 %."
                  : field === "name" && small
                    ? "La désignation est obligatoire."
                    : field === "name"
                      ? "Désignation trop longue."
                      : field === "project"
                        ? "Le projet est obligatoire."
                        : field === "email"
                          ? "Adresse e-mail du client invalide."
                          : lineId
                            ? "Valeur refusée sur cette ligne."
                            : "Une valeur du devis est refusée.";
    const key = `${lineId}:${message}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ lineId, message }];
  });
}
export type Line = z.infer<typeof quoteLineSchema>;
/** Produits d'un lot, posés seulement quand la ligne en a. */
export type LotParts<L> = { parts?: L[] };
type PricedLine = Pick<
  Line,
  | "price"
  | "qty"
  | "discount"
  | "taxable"
  | "vatRate"
  | "sourcePrice"
  | "sourceIncludesTax"
  | "sourceVatRate"
  | "fromShopGrossPrice"
  | "manualGross"
  | "deliveryFee"
  | "chargePercent"
  | "variantId"
> & { parts?: PricedLine[] };

export function grossUnit(l: PricedLine): number | null {
  if (l.parts?.length || !l.taxable || l.vatRate === null) return null;

  if (
    l.manualGross !== undefined &&
    l.sourcePrice === null &&
    !l.variantId &&
    !l.deliveryFee &&
    l.chargePercent === null
  )
    return l.price === Math.round(l.manualGross / (1 + l.vatRate / 100)) ? l.manualGross : null;

  if (
    !l.fromShopGrossPrice ||
    !l.sourceIncludesTax ||
    l.sourcePrice === null ||
    l.sourceVatRate !== l.vatRate ||
    l.price !== Math.round(l.sourcePrice / (1 + l.vatRate / 100))
  )
    return null;

  return l.sourcePrice;
}
const lineGross = (l: PricedLine) => {
  const g = grossUnit(l);
  return g === null ? null : percentOf(g * l.qty, remainingPercent(l.discount));
};
/**
 * TVA comprise dans un montant TVAC, arrondie par ligne : la règle de Shopify
 * pour une boutique aux prix TVAC (vérifiée le 27/11/2026 par draftOrderCalculate :
 * 3 × 50 € + 55 € + 10 € + 2 × 1 249 € à −7 % donnent 440,51 € de TVA).
 */
const includedTax = (gross: number, rate: number) =>
  Math.round((gross * rate) / (100 + rate));
export const lineTotal = (l: PricedLine): number => {
  if (l.parts?.length)
    return expandLine(l).reduce((n, p) => n + lineTotal(p), 0);
  const g = lineGross(l);
  if (g !== null) return g - includedTax(g, l.vatRate!);
  return percentOf(l.price * l.qty, remainingPercent(l.discount));
};
export const lineTax = (l: PricedLine): number => {
  if (l.parts?.length) return expandLine(l).reduce((n, p) => n + lineTax(p), 0);
  if (!l.taxable || l.vatRate === null) return 0;
  const g = lineGross(l);
  if (g !== null) return includedTax(g, l.vatRate);
  return Math.round((lineTotal(l) * l.vatRate) / 100);
};
export const chosen = <G extends { selected: string; items: { id: string }[] }>(g: G) =>
  // SAFETY: un groupe a toujours au moins une ligne (quoteSchema).
  (g.items.find((i) => i.id === g.selected) ?? g.items[0]) as G["items"][number];
export function syncLot<L extends Line>(l: L): L {
  if (!l.parts?.length) return l;
  const rates = new Set(l.parts.map((p) => p.vatRate));
  return {
    ...l,
    price: l.parts.reduce((n, p) => n + p.price * p.qty, 0),
    priceConfirmed: l.parts.every((p) => p.priceConfirmed),
    taxable: l.parts.every((p) => p.taxable),
    vatRate: rates.size === 1 ? l.parts[0].vatRate : null,
    variantId: null,
    sourcePrice: null,
    sourceIncludesTax: false,
    sourceVatRate: null,
    fromShopGrossPrice: undefined,
    manualGross: undefined,
    unitCost: undefined,
    costBreakdown: undefined,
    manualPreset: undefined,
    manualDelivery: undefined,
    manualRef: undefined,
    manualColor: undefined,
    manualPhoto: undefined,
    stashedFixedAmount: undefined,
    areaPricing: undefined,
    requiresShipping: l.parts.some((p) => p.requiresShipping),
    image: l.image || l.parts.find((p) => p.image)?.image || "",
    family: l.family || l.parts[0].family,
  };
}
export function selectedLines(s: QuoteState) {
  return [
    ...s.groups.flatMap((g) => expandLine(chosen(g))),
    ...s.extras.filter((e) => e.selected),
  ];
}
export function readState(text: string | null | undefined): QuoteState | null {
  try {
    const r = quoteSchema.safeParse(JSON.parse(text ?? ""));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export function totals(s: QuoteState) {
  const base = s.groups.reduce((n, g) => n + lineTotal(g.items[0]), 0),
    selected = s.groups.reduce(
      (n, g) => n + lineTotal(chosen(g)),
      0,
    ),
    extras = s.extras
      .filter((e) => e.selected)
      .reduce((n, e) => n + lineTotal(e), 0);
  return { base, delta: selected - base, extras, total: selected + extras };
}
export function costBreakdown(s: QuoteState, amountOf: (line: Line) => number = lineTotal) {
  const products = s.groups.reduce(
      (n, g) => n + amountOf(chosen(g)),
      0,
    ),
    delivery = s.extras
      .filter((e) => e.selected && e.deliveryFee)
      .reduce((n, e) => n + amountOf(e), 0),
    options = s.extras
      .filter((e) => e.selected && !e.deliveryFee)
      .reduce((n, e) => n + amountOf(e), 0);
  const deliveryName = s.extras.find((e) => e.selected && e.deliveryFee)?.name ??
    deliveryFeeLabel(DELIVERY_PERCENT);
  return {
    products,
    options,
    delivery,
    deliveryName,
    total: products + options + delivery,
  };
}
/** Mention obligatoire d'un indépendant en franchise (art. 56bis du Code de la TVA). */
export const FRANCHISE_NOTICE =
  "Régime particulier de franchise des petites entreprises : TVA non applicable.";
export const grossTag = (s: Pick<QuoteState, "vatFranchise">) =>
  s.vatFranchise ? "" : "TVAC";

export function franchiseLine<L extends Line>(l: L): L {
  const parts = l.parts?.map(franchiseLine);
  const rate = l.taxable && l.vatRate !== null ? l.vatRate : 0;
  const unit = grossUnit(l) ?? Math.round(l.price * (1 + rate / 100));
  const lot: LotParts<NonNullable<typeof parts>[number]> = {};

  if (parts) lot.parts = parts;

  return {
    ...l,
    ...lot,
    price: parts ? parts.reduce((n, p) => n + p.price * p.qty, 0) : unit,
    vatRate: 0,
    sourcePrice: null,
    sourceIncludesTax: false,
    sourceVatRate: null,
    fromShopGrossPrice: undefined,
    manualGross: undefined,
  };
}

export function franchiseView(s: QuoteState): QuoteState {
  if (!s.vatFranchise) return s;
  return {
    ...s,
    groups: s.groups.map((g) => ({ ...g, items: g.items.map(franchiseLine) })),
    extras: s.extras.map(franchiseLine),
  };
}
export const mikadoTotals = (state: QuoteState) =>
  fiscalTotals({ ...state, vatFranchise: false });

export function hasPendingQuote(s: QuoteState) {
  return s.groups.some((g) => g.items.some((i) => i.pendingQuote));
}

export function fiscalTotals(state: QuoteState) {
  const s = franchiseView(state);
  const lines = selectedLines(s),
    net = totals(s).total,
    complete =
      s.schemaVersion === 2 &&
      lines.length > 0 &&
      !hasPendingQuote(s) &&
      lines.every(
        (l) => l.priceConfirmed && (!l.taxable || l.vatRate !== null),
      );
  const bins = new Map<number, number>();
  for (const l of lines) {
    if (!s.vatFranchise && l.taxable && l.vatRate !== null)
      bins.set(
        l.vatRate,
        (bins.get(l.vatRate) || 0) + lineTax(l),
      );
  }
  const taxLines = [...bins]
    .sort(([a], [b]) => a - b)
    .map(([rate, amount]) => ({ rate, amount }));
  const tax = taxLines.reduce((n, l) => n + l.amount, 0),
    gross = net + tax,
    deposit =
      s.depositPercent === null
        ? null
        : percentOf(gross, s.depositPercent);
  return {
    complete,
    net,
    tax,
    gross,
    taxLines,
    deposit,
    balance: deposit === null ? null : gross - deposit,
  };
}
export function assertPriced(s: QuoteState) {
  if (s.schemaVersion !== 2)
    throw Error("Dupliquez cet ancien devis en version B2B avant conversion.");
  if (!fiscalTotals(s).complete)
    throw Error(
      "Vérifiez les prix HTVA et la TVA de toutes les lignes retenues.",
    );
}
export function setQuantity(
  s: QuoteState,
  id: string,
  qty: number,
): QuoteState {
  return {
    ...s,
    groups: s.groups.map((g) =>
      g.items.some((i) => i.parts?.some((p) => p.id === id))
        ? {
            ...g,
            items: g.items.map((i) =>
              i.parts?.some((p) => p.id === id)
                ? syncLot({
                    ...i,
                    parts: i.parts.map((p) => (p.id === id ? { ...p, qty } : p)),
                  })
                : i,
            ),
          }
        : g.items.some((i) => i.id === id)
        ? {
            ...g,
            items: g.items.map((i) =>
              g.syncQty || i.id === id ? { ...i, qty } : i,
            ),
          }
        : g,
    ),
    extras: s.extras.map((e) => (e.id === id ? { ...e, qty } : e)),
  };
}

export function removeLine(s: QuoteState, id: string): QuoteState {
  const sectionOrder = quoteSections(s).map((section) => section.id);
  const remainingGroups = s.groups.flatMap((group) => {
    const items = group.items
      .filter((item) => item.id !== id)
      .flatMap((item) => {
        if (!item.parts?.some((p) => p.id === id)) return [item];
        const parts = item.parts.filter((p) => p.id !== id);
        return parts.length ? [syncLot({ ...item, parts })] : [];
      });
    if (!items.length) return [];
    return [
      {
        ...group,
        items,
        selected: items.some((item) => item.id === group.selected)
          ? group.selected
          : items[0].id,
      },
    ];
  });
  const groupsBySection = new Map<string, QuoteState["groups"]>();
  for (const group of remainingGroups) {
    const sectionId = group.sectionId || `legacy:${group.section || "Produits"}`;
    const groups = groupsBySection.get(sectionId) || [];
    groups.push(group);
    groupsBySection.set(sectionId, groups);
  }
  return {
    ...s,
    groups: sectionOrder.flatMap((sectionId) =>
      groupsBySection.get(sectionId) || [],
    ),
    extras: s.extras.filter(
      (extra) =>
        extra.id !== id &&
        (!extra.parent ||
          !s.groups.some((g) => g.id === extra.parent) ||
          remainingGroups.some((g) => g.id === extra.parent)),
    ),
  };
}
/**
 * « Annuler » après une suppression : remet la ligne retirée à sa place dans
 * le devis actuel, sans toucher aux retouches faites depuis (relecture du
 * 15/12/2026 : rendre l'instantané d'avant perdait une quantité changée).
 */
export function restoreLine(current: QuoteState, before: QuoteState, id: string): QuoteState {
  const insert = <T extends { id: string }>(list: T[], item: T, at: number) =>
    list.some((x) => x.id === item.id)
      ? list
      : [...list.slice(0, at), item, ...list.slice(at)];
  const extraAt = before.extras.findIndex((e) => e.id === id);
  if (extraAt >= 0) return { ...current, extras: insert(current.extras, before.extras[extraAt], extraAt) };
  const lot = before.groups.flatMap((g) => g.items).find((i) => i.parts?.some((p) => p.id === id));
  const live = lot && current.groups.flatMap((g) => g.items).find((i) => i.id === lot.id);
  if (lot && live) {
    const part = lot.parts!.find((p) => p.id === id)!;
    const at = lot.parts!.indexOf(part);
    return {
      ...current,
      groups: current.groups.map((g) => ({
        ...g,
        items: g.items.map((i) =>
          i.id === lot.id ? syncLot({ ...i, parts: insert(i.parts ?? [], part, at) }) : i,
        ),
      })),
    };
  }
  // Un lot vidé part avec son dernier produit : c'est le lot qui revient.
  const itemId = lot?.id ?? id;
  const group = before.groups.find((g) => g.items.some((i) => i.id === itemId));
  if (!group) return current;
  const item = group.items.find((i) => i.id === itemId)!;
  const kept = current.groups.find((g) => g.id === group.id);
  if (kept)
    return {
      ...current,
      groups: current.groups.map((g) =>
        g.id === group.id
          ? {
              ...g,
              items: insert(g.items, item, group.items.indexOf(item)),
              selected: group.selected === itemId ? itemId : g.selected,
            }
          : g,
      ),
    };
  // Produit entier retiré : il revient après le produit qui le précédait,
  // avec ses options.
  const at = before.groups.indexOf(group);
  const previous = before.groups
    .slice(0, at)
    .reverse()
    .find((g) => current.groups.some((x) => x.id === g.id));
  const index = previous ? current.groups.findIndex((g) => g.id === previous.id) + 1 : 0;
  const options = before.extras.filter(
    (e) => e.parent === group.id && !current.extras.some((x) => x.id === e.id),
  );
  return {
    ...current,
    groups: insert(current.groups, group, index),
    extras: [...current.extras, ...options],
  };
}
export type ExtraKind = "option" | "delivery" | "service";
export const extraKind = (
  s: { groups: { id: string }[] },
  e: { parent?: string; deliveryFee?: boolean },
): ExtraKind =>
  s.groups.some((g) => g.id === e.parent)
    ? "option"
    : e.deliveryFee
      ? "delivery"
      : "service";
/** Options rattachées à un produit du devis. */
export const optionsOf = (s: QuoteState, groupId: string) =>
  s.extras.filter((e) => e.parent === groupId);
export const services = (s: QuoteState) =>
  s.extras.filter((e) => extraKind(s, e) === "service");
export function fromGross(l: Line, rate: number): Line {
  if (l.sourcePrice === null) throw Error("Prix source absent.");
  return {
    ...l,
    price: Math.round(l.sourcePrice / (1 + rate / 100)),
    sourceVatRate: rate,
    priceConfirmed: true,
  };
}
export function withShopGrossPrices(s: QuoteState): QuoteState {
  if (s.schemaVersion !== 2) return s;
  const mark = <L extends Line>(l: L): L =>
    l.sourceIncludesTax && l.sourcePrice !== null && !l.fromShopGrossPrice
      ? { ...l, fromShopGrossPrice: true }
      : l;
  return {
    ...s,
    groups: s.groups.map((g) => ({ ...g, items: g.items.map((i) => eachPart(mark(i), mark)) })),
    extras: s.extras.map(mark),
  };
}
function eachPart<L extends Line>(l: L, f: (p: Line) => Line): L {
  return l.parts ? syncLot({ ...l, parts: l.parts.map(f) }) : l;
}
export function upgradeQuote(s: QuoteState): QuoteState {
  const convert = (l: Line) => ({
    ...l,
    sourcePrice: l.price,
    sourceIncludesTax: s.taxesIncluded,
    price: s.taxesIncluded ? 0 : l.price,
    priceConfirmed: !s.taxesIncluded,
  });
  return quoteSchema.parse({
    ...s,
    schemaVersion: 2,
    taxesIncluded: false,
    groups: s.groups.map((g) => ({
      ...g,
      syncQty: g.items.every((i) => i.qty === g.items[0].qty),
      items: g.items.map((i) => eachPart(convert(i), convert)),
    })),
    extras: s.extras.map((e) => ({ ...convert(e), selected: e.selected })),
  });
}
export function cents(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw Error("Montant monétaire invalide");
  const [a, b = ""] = s.split(".");
  return Number(a) * 100 + Number(b.padEnd(2, "0"));
}
export const amount = (c: number) => (c / 100).toFixed(2);
export const signedMoney = (c: number) => (c > 0 ? "+" : "") + money(c);
export const reference = (id: number, date: string | Date) =>
  `DEV-${new Date(date).getFullYear()}-${String(id).padStart(4, "0")}`;
export const DELIVERY_WISH_NOTE =
  "Sans engagement sur les délais des fabricants.";
/**
 * Validité d'un devis : un mois, fixe (Cyril, 05/12/2026). Les prix des marques
 * changent ; au-delà, on prépare une nouvelle version. Le serveur la recalcule
 * à chaque enregistrement, donc à la préparation du PDF.
 */
export const VALIDITY_MONTHS = 1;
export function validityFrom(from: Date = new Date()): string {
  const [y, m, d] = from
    .toLocaleDateString("sv-SE", { timeZone: "Europe/Brussels" })
    .split("-")
    .map(Number);
  const last = new Date(Date.UTC(y, m - 1 + VALIDITY_MONTHS + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + VALIDITY_MONTHS, Math.min(d, last)))
    .toISOString()
    .slice(0, 10);
}
export function endOfBrusselsDay(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 23, 59, 59, 999);
  const offset = (at: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Brussels",
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
        .formatToParts(new Date(at))
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000;
  };
  // Deux passes : le décalage du jour visé, même un jour de changement d'heure.
  let t = guess - offset(guess);
  t = guess - offset(t);
  return new Date(t);
}
export const DEFAULT_NOTE =
  "Les alternatives non retenues sont exclues du total. Les options sont présentées séparément.";
const STOCK_TEXTS = [DEFAULT_NOTE, "À confirmer", "À convenir à la commande", "Produits"];

export function inClientLanguage(s: QuoteState): QuoteState {
  const lang = s.language ?? "fr";
  if (lang === "fr") return s;
  const stock = (v: string) => (STOCK_TEXTS.includes(v.trim()) ? translate(lang, v.trim()) : v);
  return {
    ...s,
    note: stock(s.note),
    delivery: stock(s.delivery),
    terms:
      s.payment === "custom" || s.payment === "legacy"
        ? stock(s.terms)
        : paymentText(s.payment, s.depositPercent, s.terms, lang),
    groups: s.groups.map((g) => ({ ...g, section: stock(g.section || "Produits") })),
    extras: s.extras.map((e) =>
      e.deliveryFee ? { ...e, name: deliveryFeeLabel(e.chargePercent, lang) } : e,
    ),
  };
}

export function emptyQuote(_taxesIncluded = false): QuoteState {
  return quoteSchema.parse({
    schemaVersion: 2,
    taxPolicy: "BE21",
    payment: "unspecified",
    project: "Nouveau projet",
    client: "",
    contact: "",
    email: "",
    phone: "",
    customerId: null,
    shipping: addressSchema.parse({}),
    billing: addressSchema.parse({}),
    billingSame: true,
    validity: validityFrom(),
    terms: "À convenir à la commande",
    depositPercent: null,
    delivery: "À confirmer",
    access: accessSchema.parse({}),
    note: DEFAULT_NOTE,
    currency: "EUR",
    taxesIncluded: false,
    groups: [],
    extras: [],
  });
}

type ClientFields = Pick<
  QuoteState,
  "firstName" | "lastName" | "company" | "client" | "contact" | "shipping" | "billing"
>;

export function clientNames(s: ClientFields) {
  if (s.firstName || s.lastName || s.company)
    return { firstName: s.firstName, lastName: s.lastName, company: s.company };
  const person = s.contact || (s.client && !s.shipping.company ? s.client : "");
  const [first, ...rest] = person.trim().split(/\s+/);
  return {
    firstName: rest.length ? first : "",
    lastName: rest.length ? rest.join(" ") : first || "",
    company: s.client && s.client !== person ? s.client : s.shipping.company,
  };
}

export function withClientNames<T extends ClientFields>(s: T): T {
  const firstName = s.firstName.trim(),
    lastName = s.lastName.trim(),
    company = s.company.trim(),
    person = [firstName, lastName].filter(Boolean).join(" ");
  const fill = (a: T["shipping"]) => ({
    ...a,
    firstName: a.firstName || firstName,
    lastName: a.lastName || lastName,
    company: a.company || company,
  });
  return {
    ...s,
    firstName,
    lastName,
    company,
    client: company || person,
    contact: person,
    shipping: fill(s.shipping),
    billing: fill(s.billing),
  };
}

export function newQuote(taxesIncluded = false): QuoteState {
  const base = emptyQuote(taxesIncluded);
  return setDeliveryFee(
    {
      ...base,
      payment: "deposit",
      depositPercent: DEFAULT_DEPOSIT_PERCENT,
      terms: paymentText("deposit", DEFAULT_DEPOSIT_PERCENT),
    },
    true,
    crypto.randomUUID(),
  );
}
export const DEFAULT_DEPOSIT_PERCENT = 40;

function chargeBase(s: {
  groups: { id: string; selected: string; items: Line[] }[];
  extras: (Line & { selected: boolean; parent?: string })[];
}) {
  let products = 0;
  let delivery = 0;

  function add(line: Line) {
    for (const p of expandLine(line)) {
      if (p.requiresShipping === false) continue;
      const amount = lineTotal(p);
      products += amount;

      // Une livraison comprise ne dispense pas des autres prestations au pourcentage.
      if (p.manualDelivery !== "included") delivery += amount;
    }
  }

  for (const g of s.groups) add(chosen(g));

  for (const e of s.extras) {
    if (e.selected && e.chargePercent === null && extraKind(s, e) === "option") add(e);
  }

  return (charge: Line) => charge.deliveryFee ? delivery : products;
}
export function setChargeMode(
  s: QuoteState,
  id: string,
  mode: "fixed" | "percent",
): QuoteState {
  return repriceExtras({
    ...s,
    extras: s.extras.map((e) => {
      if (e.id !== id || e.deliveryFee) return e;
      if (mode === "percent") {
        if (e.chargePercent !== null) return e;
        return {
          ...e,
          chargePercent: 5,
          manualGross: undefined,
          areaPricing: undefined,
          stashedFixedAmount: {
            areaPricing: e.areaPricing,
            price: e.price,
            qty: e.qty,
            discount: e.discount,
            manualGross: e.manualGross,
          },
        };
      }
      if (e.chargePercent === null) return e;
      const { stashedFixedAmount: stashed, ...rest } = e;
      return {
        ...rest,
        chargePercent: null,
        price: stashed?.price ?? 0,
        manualGross: stashed?.manualGross,
        ...(stashed?.areaPricing && { areaPricing: stashed.areaPricing }),
        qty: stashed?.qty ?? 1,
        discount: stashed?.discount ?? 0,
        priceConfirmed: Boolean(stashed),
      };
    }),
  });
}
export function repriceExtras(s: QuoteState): QuoteState {
  const base = chargeBase(s);
  return {
    ...s,
    extras: s.extras.map((e) =>
      e.chargePercent === null
        ? e
        : {
            ...e,
            variantId: null,
            qty: 1,
            discount: 0,
            price: percentOf(base(e), e.chargePercent),
            priceConfirmed: true,
          },
    ),
  };
}

export function clientView(s: QuoteState): QuoteState {
  if (!s.hideDiscounts) return s;
  const plain = <T extends { discount: number }>(l: T) => ({ ...l, discount: 0 });
  return repriceExtras({
    ...s,
    groups: s.groups.map((g) => ({ ...g, items: g.items.map(plain) })),
    extras: s.extras.map(plain),
  });
}

export function paymentText(mode: string, percent: number | null, custom = "", lang: Lang = "fr") {
  const t = (src: string, v?: Record<string, string>) => translate(lang, src, v);
  if (mode === "deposit")
    return t("Acompte de {p} % à la commande, solde de {rest} % avant livraison", {
      p: rateText(percent ?? 0, lang),
      rest: rateText(remainingPercent(percent ?? 0), lang),
    });
  if (mode === "installments")
    return t("30 % d’acompte à la commande, 50 % avant livraison et 20 % après livraison");
  if (mode === "full") return t("Paiement intégral à la commande");
  if (mode === "cash") return t("Paiement comptant");
  if (mode === "unspecified") return t("À convenir à la commande");
  return custom;
}
export function paymentSchedule(s: QuoteState, gross: number, lang: Lang = s.language ?? "fr") {
  const t = (src: string, v?: Record<string, string>) => translate(lang, src, v);
  if (s.payment === "installments") {
    const deposit = Math.round(gross * 0.3),
      beforeDelivery = Math.round(gross * 0.5);
    return [
      { label: t("Acompte à la commande · 30 %"), amount: deposit },
      { label: t("Avant livraison · 50 %"), amount: beforeDelivery },
      {
        label: t("Après livraison · 20 %"),
        amount: gross - deposit - beforeDelivery,
      },
    ];
  }
  if (s.depositPercent !== null) {
    const deposit = percentOf(gross, s.depositPercent);
    return [
      { label: t("Acompte · {p} %", { p: rateText(s.depositPercent, lang) }), amount: deposit },
      {
        label: t("Solde avant livraison"),
        amount: gross - deposit,
      },
    ];
  }
  return [];
}
export function applyMikadoPolicy(s: QuoteState): QuoteState {
  const previous = s.schemaVersion === 1 ? upgradeQuote(s) : s;
  const convert = (l: Line): Line => ({
    ...(!l.priceConfirmed && l.sourcePrice !== null ? fromGross(l, 21) : l),
    vatRate: 21,
    taxable: true,
  });
  return quoteSchema.parse({
    ...previous,
    taxPolicy: "BE21",
    payment:
      previous.payment === "legacy" && previous.depositPercent !== null
        ? "deposit"
        : previous.payment,
    groups: previous.groups.map((g) => ({
      ...g,
      items: g.items.map((i) => eachPart(convert(i), convert)),
    })),
    extras: previous.extras.map((e) => ({
      ...convert(e),
      selected: e.selected,
    })),
  });
}
export function quoteSections(s: QuoteState, { empty = false }: { empty?: boolean } = {}) {
  const map = new Map<
    string,
    { id: string; title: string; groups: QuoteState["groups"] }
  >();
  for (const g of s.groups) {
    const id = g.sectionId || `legacy:${g.section || "Produits"}`;
    if (!map.has(id))
      map.set(id, { id, title: g.section || "Produits", groups: [] });
    map.get(id)!.groups.push(g);
  }
  if (empty)
    for (const r of s.rooms ?? [])
      if (!map.has(r.id)) map.set(r.id, { id: r.id, title: r.title, groups: [] });
  const order = new Map((s.rooms ?? []).map((r, i) => [r.id, i]));
  return [...map.values()]
    .map((x, i) => ({ x, i }))
    .sort((a, b) => (order.get(a.x.id) ?? -1) - (order.get(b.x.id) ?? -1) || a.i - b.i)
    .map(({ x }) => x);
}

export function moveRoom(s: QuoteState, id: string, step: -1 | 1): QuoteState {
  const list = quoteSections(s, { empty: true });
  const from = list.findIndex((x) => x.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= list.length || list.length > 50) return s;
  [list[from], list[to]] = [list[to], list[from]];
  const rooms = list.map((x) => ({
    ...x,
    cover: s.rooms?.find((r) => r.id === x.id)?.cover,
    id: x.id.startsWith("legacy:") ? crypto.randomUUID() : x.id,
  }));
  return {
    ...s,
    rooms: rooms.map((x) => ({
      id: x.id,
      title: (x.groups[0]?.section ?? x.title).slice(0, 150),
      ...(x.cover && { cover: x.cover }),
    })),
    groups: rooms.flatMap((x) => x.groups.map((g) => ({ ...g, sectionId: x.id }))),
  };
}

export function addRoom(s: QuoteState, title: string, id: string = crypto.randomUUID()): QuoteState {
  return { ...s, rooms: [...(s.rooms ?? []), { id, title: title.trim().slice(0, 150) }] };
}

export function fillRoom(s: QuoteState, _id: string): QuoteState {
  return s;
}

export const DELIVERY_OPTIONS = [
  { percent: 5, label: "Livraison + installation" },
  { percent: 3, label: "Livraison porte à porte" },
] as const;
export const DELIVERY_PERCENT = 5;

export function deliveryFeeLabel(percent: number | null | undefined, lang: Lang = "fr"): string {
  return translate(
    lang,
    DELIVERY_OPTIONS.find((o) => o.percent === percent)?.label ??
      DELIVERY_OPTIONS[0].label,
  );
}

export function setDeliveryFee(
  s: QuoteState,
  enabled: boolean,
  id: string,
  percent?: number,
): QuoteState {
  const existing = s.extras.find((e) => e.deliveryFee);
  const rate = Math.min(
    100,
    Math.max(0, percent ?? existing?.chargePercent ?? DELIVERY_PERCENT),
  );
  const extras = s.extras.filter((e) => !e.deliveryFee);
  if (enabled)
    extras.push({
      ...lineSchema.parse({
        id: existing?.id ?? id,
        name: deliveryFeeLabel(rate),
        qty: 1,
        price: 0,
        discount: 0,
        chargePercent: rate,
        deliveryFee: true,
        taxable: true,
        vatRate: 21,
        requiresShipping: false,
      }),
      selected: true,
    });
  return repriceExtras({ ...s, extras });
}

export function makeLot(
  s: QuoteState,
  itemId: string,
  lotId: string = crypto.randomUUID(),
): QuoteState {
  if (s.groups.some((g) => g.items.some((i) => i.id === itemId && i.pendingQuote))) return s;
  return {
    ...s,
    groups: s.groups.map((g) => ({
      ...g,
      selected: g.selected === itemId ? lotId : g.selected,
      items: g.items.map((i) =>
        i.id !== itemId || i.parts
          ? i
          : syncLot({
              ...i,
              id: lotId,
              image: "",
              sku: "",
              detail: "",
              parts: [{ ...i, qty: 1, discount: 0 }],
            }),
      ),
    })),
  };
}

export function lotName(parts: { name: string }[]): string {
  if (parts.length < 2) return parts[0]?.name || "Lot";
  const words = parts.map((p) => p.name.split(" - ")[0].trim().split(/\s+/));
  const common: string[] = [];
  for (let i = 0; i < words[0].length && words.every((w) => w[i] === words[0][i]); i++)
    common.push(words[0][i]);
  return common.length >= 2 ? common.join(" ") : `Lot de ${parts.length} produits`;
}

export function addToLot(s: QuoteState, lotId: string, lines: Line[]): QuoteState {
  return {
    ...s,
    groups: s.groups.map((g) => ({
      ...g,
      items: g.items.map((i) => {
        if (i.id !== lotId || !i.parts) return i;
        const parts = [
          ...i.parts,
          ...lines.map(({ parts: _parts, ...p }) => ({ ...p, qty: 1, discount: 0 })),
        ].slice(0, 20);
        return syncLot({
          ...i,
          name: i.name === lotName(i.parts) ? lotName(parts) : i.name,
          parts,
        });
      }),
    })),
  };
}

export function hasDeliveryAddress(a: { address1: string; city: string; zip: string }) {
  return Boolean(a.address1.trim() && a.city.trim() && a.zip.trim());
}

export function shipsGoods(s: { groups: { items: { requiresShipping?: boolean }[] }[] }) {
  return s.groups.some((g) => g.items.some((i) => i.requiresShipping !== false));
}

export function needsDeliveryAddress(s: {
  shipping: { address1: string; city: string; zip: string };
  groups: { items: { requiresShipping?: boolean }[] }[];
}) {
  return shipsGoods(s) && !hasDeliveryAddress(s.shipping);
}

export function missingEssentials(s: {
  payment: string;
  delivery: string;
}) {
  const out: string[] = [];
  if (s.payment === "unspecified" || s.payment === "legacy") out.push("les modalités de paiement");
  const d = s.delivery.trim().toLowerCase();
  if (!d || d.startsWith("à confirmer") || d.startsWith("a confirmer")) out.push("la date de livraison souhaitée");
  return out;
}
