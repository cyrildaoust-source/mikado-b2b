import { z } from "zod";
import { expandLine } from "./lot";
import { LANGS, translate, type Lang } from "../i18n/core";
export { expandLine, isLot } from "./lot";
import { dashed, money } from "./format";
import { conversionNeedsCheck, lastReleased } from "./quote-status";
export { dashed, money };
const text = z.string().max(4000);
/** Plafond d'un prix unitaire saisi : 1 000 000 €. */
export const LINE_PRICE_MAX = 100000000;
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
/**
 * Accès au lieu de livraison, en lignes lisibles pour le client, le PDF et le
 * poseur. Vide si rien n'est renseigné.
 */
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
/**
 * Ce qui manque pour juger la faisabilité d'une livraison avec Mikado Deco :
 * l'étage et l'ascenseur. Vide sans ligne de livraison.
 */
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
  sourcePrice: cent.nullable().default(null),
  sourceIncludesTax: z.boolean().default(false),
  deliveryFee: z.boolean().optional(),
  chargePercent: z.number().min(0).max(100).nullable().default(null),
  // Montant fixe d'une prestation, gardé le temps qu'elle est en pourcentage :
  // le retour à « Montant fixe » le rétablit au lieu du montant calculé.
  fixed: z
    .object({
      price: z.number().int().min(0).max(LINE_PRICE_MAX),
      qty: z.number().int().min(1).max(10000),
      discount: z.number().min(0).max(100),
    })
    .optional(),
  sourceVatRate: z.number().min(0).max(100).nullable().default(null),
  // Ligne calculée depuis le prix TVAC de la boutique (Cyril, 27/11/2026).
  // Absent sur les révisions plus anciennes : leurs montants restent tels quels.
  exactGross: z.boolean().optional(),
  // Famille du produit (type Shopify) : filtre du catalogue pour ses alternatives.
  family: z.string().max(150).optional(),
  // Marque (vendor Shopify) : commandes de Mikado Deco par marque.
  vendor: z.string().max(250).optional(),
});
/** Produit d'un lot : une ligne ordinaire, sa quantité est celle d'un lot. */
export const partSchema = baseLine;
export const lineSchema = baseLine.extend({
  // Lot : les produits vendus ensemble. Le prix de la ligne est leur somme.
  parts: z.array(baseLine).min(1).max(20).optional(),
});
export const quoteSchema = z
  .object({
    schemaVersion: z.union([z.literal(1), z.literal(2)]).default(1),
    // Langue du client (13/12/2026) : celle de sa page, du PDF et des e-mails
    // qu'il reçoit. Choisie par le bureau ; le français sur les anciens devis.
    language: z.enum(LANGS).default("fr"),
    taxPolicy: z.enum(["historical", "BE21"]).default("historical"),
    payment: z.enum(PAYMENT_MODES).default("legacy"),
    project: z.string().min(1, "Le projet est obligatoire.").max(150),
    client: z.string().max(150),
    contact: z.string().max(150),
    email: z.union([z.literal(""), z.string().email()]),
    // Téléphone pour la livraison : celui du client ou de la personne sur
    // le chantier (audit architecte du 12/12/2026). Jamais sur la page client.
    phone: z.string().max(40).default(""),
    customerId: z
      .string()
      .regex(/^gid:\/\/shopify\/Customer\/\d+$/)
      .nullable(),
    customerVat: z.string().max(100).default(""),
    // Fiche client : prénom, nom, société facultative (client et contact en découlent).
    firstName: z.string().max(150).default(""),
    lastName: z.string().max(150).default(""),
    company: z.string().max(150).default(""),
    shipping: addressSchema,
    billing: addressSchema,
    billingSame: z.boolean(),
    // Version client : le PDF montre les prix publics, sans les remises de l'architecte.
    hideDiscounts: z.boolean().default(false),
    // Bureau d'un indépendant en franchise de TVA (audit architecte du 12/12/2026) :
    // il ne facture pas de TVA à son client. Posé par le serveur d'après la fiche
    // du bureau (saveQuote, publishQuote), jamais par le formulaire.
    vatFranchise: z.boolean().default(false),
    // Délai estimé pour le client, en semaines, figé à la publication
    // (clientLeadText) : le même sur le PDF et sur la page du client.
    leadText: z.string().max(300).default(""),
    validity: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    terms: text,
    depositPercent: z.number().min(0).max(100).nullable().default(null),
    delivery: text,
    // Constat 37 : accès au lieu de livraison (étage, ascenseur, monte-meubles,
    // stationnement, horaires). Absent des anciennes révisions : vide.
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
          items: z.array(lineSchema).min(1).max(20),
        }),
      )
      .max(200),
    // Pièces créées par « Ajouter une pièce » (Cyril, 04/12/2026), dans leur
    // ordre de création. Une pièce y reste quand un produit y entre (06/12/2026),
    // pour garder cet ordre ; le PDF et la page client ne montrent pas une pièce vide.
    rooms: z
      .array(z.object({ id: z.string().min(1).max(100), title: z.string().max(150) }))
      .max(50)
      .optional(),
    // Options et prestations. Une option rattachée (parent = groupe) se
    // présente sous son produit, dans sa pièce ; sans parent, c'est une
    // prestation (menuisier, carreleur, livraison…). Cochée, elle entre au total.
    extras: z
      .array(
        lineSchema.extend({
          selected: z.boolean(),
          parent: z.string().max(100).optional(),
          // Prix calculé (livraison en %) : plafond des totaux ; prix saisi :
          // plafond d'une ligne, vérifié plus bas.
          price: cent,
        }),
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
    for (const g of s.groups) {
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
            (n, e) => n + (e.chargePercent === null ? lineTotal(e) : Math.round((base * e.chargePercent) / 100)),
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
              price: Math.round((base * e.chargePercent) / 100),
              priceConfirmed: true,
            },
      ),
    };
  });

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
export type Line = z.infer<typeof lineSchema>;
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
  | "exactGross"
> & { parts?: PricedLine[] };
/**
 * Prix unitaire TVAC de la boutique quand la ligne en part sans changement :
 * prix Shopify TVAC, même taux de TVA, prix HTVA non modifié. Sinon null.
 */
export function grossUnit(l: PricedLine): number | null {
  if (
    l.parts?.length ||
    !l.exactGross ||
    !l.taxable ||
    l.vatRate === null ||
    !l.sourceIncludesTax ||
    l.sourcePrice === null ||
    l.sourceVatRate !== l.vatRate ||
    l.price !== Math.round(l.sourcePrice / (1 + l.vatRate / 100))
  )
    return null;
  return l.sourcePrice;
}
/** Total TVAC d'une ligne au prix de la boutique, remise client déduite. */
const lineGross = (l: PricedLine) => {
  const g = grossUnit(l);
  return g === null ? null : Math.round((g * l.qty * (100 - l.discount)) / 100);
};
/**
 * TVA comprise dans un montant TVAC, arrondie par ligne : la règle de Shopify
 * pour une boutique aux prix TVAC (vérifiée le 27/11/2026 par draftOrderCalculate :
 * 3 × 50 € + 55 € + 10 € + 2 × 1 249 € à −7 % donnent 440,51 € de TVA).
 */
const includedTax = (gross: number, rate: number) =>
  Math.round((gross * rate) / (100 + rate));
/**
 * Total HTVA d'une ligne. Une ligne au prix TVAC de la boutique part de ce
 * prix : deux chaises à 50 € font 100,00 € TVAC, pas 99,99 €.
 */
export const lineTotal = (l: PricedLine): number => {
  if (l.parts?.length)
    return expandLine(l).reduce((n, p) => n + lineTotal(p), 0);
  const g = lineGross(l);
  if (g !== null) return g - includedTax(g, l.vatRate!);
  return Math.round((l.price * l.qty * (100 - l.discount)) / 100);
};
export const lineTax = (l: PricedLine): number => {
  if (l.parts?.length) return expandLine(l).reduce((n, p) => n + lineTax(p), 0);
  if (!l.taxable || l.vatRate === null) return 0;
  const g = lineGross(l);
  if (g !== null) return includedTax(g, l.vatRate);
  return Math.round((lineTotal(l) * l.vatRate) / 100);
};
/** Choix retenu d'un produit du devis : une ligne, ou un lot. */
export const chosen = <G extends { selected: string; items: { id: string }[] }>(g: G) =>
  // SAFETY: un groupe a toujours au moins une ligne (quoteSchema).
  (g.items.find((i) => i.id === g.selected) ?? g.items[0]) as G["items"][number];
/**
 * Lot recalculé depuis ses produits : prix unitaire (somme pour un lot),
 * prix confirmé si tous le sont, TVA commune, photo du premier produit.
 * Un lot n'a pas de variante Shopify : ses produits en ont.
 */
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
    exactGross: undefined,
    image: l.image || l.parts.find((p) => p.image)?.image || "",
    family: l.family || l.parts[0].family,
  };
}
/** Lignes retenues, un lot donnant une ligne par produit (commande Shopify,
 *  marques, facturation). */
export function selectedLines(s: QuoteState) {
  return [
    ...s.groups.flatMap((g) => expandLine(chosen(g))),
    ...s.extras.filter((e) => e.selected),
  ];
}
/** Constat 70 : état d'un devis lu sans jamais lever d'erreur ; null s'il est illisible. */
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
export function costBreakdown(s: QuoteState) {
  const products = s.groups.reduce(
      (n, g) => n + lineTotal(chosen(g)),
      0,
    ),
    delivery = s.extras
      .filter((e) => e.selected && e.deliveryFee)
      .reduce((n, e) => n + lineTotal(e), 0),
    options = s.extras
      .filter((e) => e.selected && !e.deliveryFee)
      .reduce((n, e) => n + lineTotal(e), 0);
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
/** « TVAC » après un montant, sauf pour un bureau en franchise qui ne facture pas de TVA. */
export const grossTag = (s: Pick<QuoteState, "vatFranchise">) =>
  s.vatFranchise ? "" : "TVAC";
/**
 * Bureau en franchise de TVA : le client paie le prix TVAC habituel (celui du
 * site), sans TVA séparée, puisque le bureau ne peut ni facturer ni récupérer
 * la TVA (audit architecte du 12/12/2026). Vue d'affichage seulement : chaque
 * ligne prend son prix unitaire TVAC et une TVA nulle. Jamais enregistrée,
 * jamais passée au calcul de la facture pro (proBilling).
 */
export function franchiseView(s: QuoteState): QuoteState {
  if (!s.vatFranchise) return s;
  const conv = <L extends Line>(l: L): L => {
    const parts = l.parts?.map(conv);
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
      exactGross: undefined,
    };
  };
  return {
    ...s,
    groups: s.groups.map((g) => ({ ...g, items: g.items.map(conv) })),
    extras: s.extras.map(conv),
  };
}
/**
 * Montants que Mikado Deco calcule, compare à Shopify et facture : toujours
 * avec la TVA, même quand le bureau est en franchise. La franchise ne change
 * que ce que le client lit (franchiseView) ; Shopify et Odoo comptent la TVA
 * belge (audit du 12/12/2026 : sinon le devis d'un bureau en franchise ne se
 * figeait plus dès qu'une adresse de livraison était saisie).
 */
export const mikadoTotals = (state: QuoteState) =>
  fiscalTotals({ ...state, vatFranchise: false });

export function fiscalTotals(state: QuoteState) {
  const s = franchiseView(state);
  const lines = selectedLines(s),
    net = totals(s).total,
    complete =
      s.schemaVersion === 2 &&
      lines.length > 0 &&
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
        : Math.round((gross * s.depositPercent) / 100);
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
    // Un produit retiré d'un lot ; le lot vidé part avec son dernier produit.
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
    // Les options d'un produit retiré partent avec lui.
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
/** Options rattachées à un produit du devis. */
export const optionsOf = (s: QuoteState, groupId: string) =>
  s.extras.filter((e) => e.parent === groupId);
/** Prestations : lignes hors produits, sans rattachement (ou orphelines). */
export const services = (s: QuoteState) =>
  s.extras.filter(
    (e) => !e.deliveryFee && !s.groups.some((g) => g.id === e.parent),
  );
export function fromGross(l: Line, rate: number): Line {
  if (l.sourcePrice === null) throw Error("Prix source absent.");
  return {
    ...l,
    price: Math.round(l.sourcePrice / (1 + rate / 100)),
    sourceVatRate: rate,
    priceConfirmed: true,
  };
}
/**
 * Brouillon enregistré : ses lignes du catalogue aux prix TVAC passent au
 * calcul depuis le prix de la boutique. Une révision figée n'est jamais
 * réécrite, son PDF et son lien gardent leurs montants.
 */
export function withExactGross(s: QuoteState): QuoteState {
  if (s.schemaVersion !== 2) return s;
  const mark = <L extends Line>(l: L): L =>
    l.sourceIncludesTax && l.sourcePrice !== null && !l.exactGross
      ? { ...l, exactGross: true }
      : l;
  return {
    ...s,
    groups: s.groups.map((g) => ({ ...g, items: g.items.map((i) => eachPart(mark(i), mark)) })),
    extras: s.extras.map(mark),
  };
}
/** Applique une transformation de ligne aux produits d'un lot. */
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
/** Livraison souhaitée : la date de l'architecte ou de son client, pas un
 *  engagement de Mikado Deco (Cyril, 05/12/2026). */
export const DELIVERY_WISH_NOTE =
  "Sans engagement sur les délais des fabricants.";
/**
 * Validité d'un devis : un mois, fixe (Cyril, 05/12/2026). Les prix des marques
 * changent ; au-delà, on prépare une nouvelle version. Le serveur la recalcule
 * à chaque enregistrement, donc à la préparation du PDF.
 */
export const VALIDITY_MONTHS = 1;
export function validityFrom(from: Date = new Date()): string {
  // Jour de Bruxelles, puis même jour le mois suivant (31 janvier → 28 février).
  const [y, m, d] = from
    .toLocaleDateString("sv-SE", { timeZone: "Europe/Brussels" })
    .split("-")
    .map(Number);
  const last = new Date(Date.UTC(y, m - 1 + VALIDITY_MONTHS + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + VALIDITY_MONTHS, Math.min(d, last)))
    .toISOString()
    .slice(0, 10);
}
/**
 * Dernier instant d'un jour à Bruxelles (23:59:59.999, heure d'été ou
 * d'hiver), pour une date AAAA-MM-JJ (audit, constat 30). Seule échéance de
 * validité : PDF, lien et serveur s'y réfèrent.
 */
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
/** Remarque posée sur un nouveau devis. */
export const DEFAULT_NOTE =
  "Les alternatives non retenues sont exclues du total. Les options sont présentées séparément.";
/** Textes posés par l'outil (et non écrits par le bureau) : traduits pour le client. */
const STOCK_TEXTS = [DEFAULT_NOTE, "À confirmer", "À convenir à la commande", "Produits"];

/**
 * Devis tel que son client le lit (13/12/2026) : les textes posés par l'outil
 * (remarque par défaut, « À confirmer », conditions de paiement, libellé de la
 * livraison) passent dans la langue du client. Le texte écrit par le bureau
 * reste tel quel : il l'écrit dans la langue de son client.
 */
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

/** Prénom, nom, société d'un devis, retrouvés aussi sur un devis plus ancien. */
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

/** Recalcule client et contact, et complète les noms des adresses restés vides. */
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

/** Nouveau devis : acompte de 40 % et livraison + installation au taux par défaut, à changer au besoin. */
export function newQuote(taxesIncluded = false): QuoteState {
  // Acompte de 40 % proposé d'office, comme Mikado Deco le facture (Cyril,
  // 05/12/2026) ; l'architecte choisit autre chose s'il le veut.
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
/** Acompte proposé d'office au client d'un nouveau devis. */
export const DEFAULT_DEPOSIT_PERCENT = 40;

/**
 * Base des frais au pourcentage (livraison + montage) : produits retenus et
 * options cochées rattachées à un produit, une option étant un produit acheté
 * en plus. Les prestations sans produit n'y entrent pas, ni une ligne dont
 * « Article à livrer » est décoché (audit du 07/12/2026 : elle augmentait
 * les frais de livraison).
 */
function chargeBase(s: {
  groups: { id: string; selected: string; items: z.infer<typeof lineSchema>[] }[];
  extras: (z.infer<typeof lineSchema> & { selected: boolean; parent?: string })[];
}): number {
  const shipped = (l: z.infer<typeof lineSchema>) =>
    expandLine(l)
      .filter((p) => p.requiresShipping !== false)
      .reduce((n, p) => n + lineTotal(p), 0);
  return (
    s.groups.reduce(
      (n, g) => n + shipped(chosen(g)),
      0,
    ) +
    s.extras
      .filter(
        (e) =>
          e.selected &&
          e.chargePercent === null &&
          s.groups.some((g) => g.id === e.parent),
      )
      .reduce((n, e) => n + shipped(e), 0)
  );
}
/** Mode de calcul d'une prestation. Vers le pourcentage, le montant fixe est
 * mis de côté ; au retour il est rétabli. Sans montant mis de côté (devis
 * antérieur), le prix repart de zéro, à confirmer : jamais le montant calculé. */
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
          fixed: { price: e.price, qty: e.qty, discount: e.discount },
        };
      }
      if (e.chargePercent === null) return e;
      const { fixed, ...rest } = e;
      return {
        ...rest,
        chargePercent: null,
        price: fixed?.price ?? 0,
        qty: fixed?.qty ?? 1,
        discount: fixed?.discount ?? 0,
        priceConfirmed: Boolean(fixed),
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
            price: Math.round((base * e.chargePercent) / 100),
            priceConfirmed: true,
          },
    ),
  };
}

/** Ce que voit le client final : sans remises si l'architecte les masque. */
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
  const t = (src: string, v?: Record<string, number>) => translate(lang, src, v);
  if (mode === "deposit")
    return t("Acompte de {p} % à la commande, solde de {rest} % avant livraison", {
      p: percent ?? 0,
      rest: 100 - (percent ?? 0),
    });
  if (mode === "installments")
    return t("30 % d’acompte à la commande, 50 % avant livraison et 20 % après livraison");
  if (mode === "full") return t("Paiement intégral à la commande");
  if (mode === "cash") return t("Paiement comptant");
  if (mode === "unspecified") return t("À convenir à la commande");
  return custom;
}
/** Échéances de paiement ; libellés dans la langue `lang` (celle du client par défaut). */
export function paymentSchedule(s: QuoteState, gross: number, lang: Lang = s.language ?? "fr") {
  const t = (src: string, v?: Record<string, number>) => translate(lang, src, v);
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
    const deposit = Math.round((gross * s.depositPercent) / 100);
    return [
      { label: t("Acompte · {p} %", { p: s.depositPercent }), amount: deposit },
      {
        label: t("Solde avant livraison"),
        amount: gross - deposit,
      },
    ];
  }
  return [];
}
export function commercialStatus(q: {
  status: string;
  version: number;
  conversion?: { status: string; orderStatus?: string | null } | null;
  /** Décisions en cours : commande directe, contresignature, facture (constat 34). */
  decisions?: { direct: boolean; status?: string }[];
  revisions?: {
    version: number;
    publishedNumber: number | null;
    sentAt: unknown;
    pdfGeneratedAt?: unknown;
  }[];
}) {
  // Constat 23 (15/12/2026) : plus de corbeille, un devis supprimé avant se lit archivé.
  if (q.status === "deleted" || q.status === "archived") return "Archivé";
  // Même règle que stage() du tableau de bord : une commande Shopify à
  // vérifier compte aussi (la liste l'ignorait avant le 14/12/2026).
  if (conversionNeedsCheck(q.conversion)) return "À vérifier";
  if (q.status === "converted") return "Commande créée";
  if (q.status === "accepted") {
    if (q.decisions?.some((d) => d.direct)) return "Commandé directement";
    const d = q.decisions?.[0];
    if (d?.status === "signed") return "Contresigné · à facturer";
    if (d?.status === "invoiced") return "Facturé · commande à créer";
    return "Accepté par le client";
  }
  const ready = lastReleased(q.revisions);
  if (!ready)
    return q.revisions?.some((r) => r.publishedNumber)
      ? "PDF à préparer"
      : "Brouillon";
  if (ready.version !== q.version) return "Modifications en cours";
  return `${ready.sentAt ? "Envoyé" : "Prêt à envoyer"} · R${ready.publishedNumber}`;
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
/** Pièces du devis dans l'ordre ; `empty` ajoute à la fin les pièces encore vides
 *  (éditeur, catalogue, mood board), absentes du PDF et de la page client. */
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
  // Les pièces gardent l'ordre de leur création (Cyril, 06/12/2026) : une
  // pièce qui reçoit son premier produit ne remonte plus avant les autres.
  // Pièces d'avant cette règle (absentes de la liste) : en tête, telles quelles.
  const order = new Map((s.rooms ?? []).map((r, i) => [r.id, i]));
  return [...map.values()]
    .map((x, i) => ({ x, i }))
    .sort((a, b) => (order.get(a.x.id) ?? -1) - (order.get(b.x.id) ?? -1) || a.i - b.i)
    .map(({ x }) => x);
}

/** Déplace une pièce entière, avec ses produits, lots et alternatives, d'un
 *  rang vers le haut (-1) ou le bas (+1) (audit du 07/12/2026 : il fallait
 *  déplacer les produits un par un). L'ordre des pièces est celui de `rooms`,
 *  qui reçoit toutes les pièces ; les produits suivent l'ordre des pièces. */
export function moveRoom(s: QuoteState, id: string, step: -1 | 1): QuoteState {
  const list = quoteSections(s, { empty: true });
  const from = list.findIndex((x) => x.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= list.length || list.length > 50) return s;
  [list[from], list[to]] = [list[to], list[from]];
  // Pièce d'un ancien devis, sans identifiant : elle en reçoit un.
  const rooms = list.map((x) => ({
    ...x,
    id: x.id.startsWith("legacy:") ? crypto.randomUUID() : x.id,
  }));
  return {
    ...s,
    rooms: rooms.map((x) => ({
      id: x.id,
      title: (x.groups[0]?.section ?? x.title).slice(0, 150),
    })),
    groups: rooms.flatMap((x) => x.groups.map((g) => ({ ...g, sectionId: x.id }))),
  };
}

/** Ajoute une pièce vide à la fin du devis. */
export function addRoom(s: QuoteState, title: string, id: string = crypto.randomUUID()): QuoteState {
  return { ...s, rooms: [...(s.rooms ?? []), { id, title: title.trim().slice(0, 150) }] };
}

/** Une pièce qui reçoit un produit garde sa place dans la liste des pièces
 *  (Cyril, 06/12/2026) : l'ordre de création ne change plus. */
export function fillRoom(s: QuoteState, _id: string): QuoteState {
  return s;
}

/**
 * Les deux formules de livraison et leur taux fixe (Cyril, 26/11/2026). Le taux
 * ne se saisit pas : on choisit une formule.
 */
export const DELIVERY_OPTIONS = [
  { percent: 5, label: "Livraison + installation" },
  { percent: 3, label: "Livraison porte à porte" },
] as const;
export const DELIVERY_PERCENT = 5;

/** Libellé d'une ligne de livraison d'après son taux ; un ancien taux garde le libellé avec installation. */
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

/**
 * Fait un lot du produit retenu d'une ligne du devis : le produit devient le
 * premier produit du lot, qui garde sa quantité et sa remise. On y ajoute
 * ensuite les autres produits.
 */
export function makeLot(
  s: QuoteState,
  itemId: string,
  lotId: string = crypto.randomUUID(),
): QuoteState {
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

/**
 * Nom proposé pour un lot (Cyril, 06/12/2026) : le nom du produit tant qu'il
 * est seul, puis les mots communs à ses produits, sans finition (« Élément de
 * canapé Develius Mellow »), sinon « Lot de 3 produits ». Le nom du premier
 * produit seul faisait croire au client que le lot n'en contenait qu'un.
 */
export function lotName(parts: { name: string }[]): string {
  if (parts.length < 2) return parts[0]?.name || "Lot";
  const words = parts.map((p) => p.name.split(" - ")[0].trim().split(/\s+/));
  const common: string[] = [];
  for (let i = 0; i < words[0].length && words.every((w) => w[i] === words[0][i]); i++)
    common.push(words[0][i]);
  return common.length >= 2 ? common.join(" ") : `Lot de ${parts.length} produits`;
}

/** Ajoute des produits à un lot, une unité chacun. Un nom resté celui proposé
 *  suit ses produits ; un nom choisi par l'architecte ne change plus. */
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

/** Adresse de livraison utilisable : rue, code postal et commune. */
export function hasDeliveryAddress(a: { address1: string; city: string; zip: string }) {
  return Boolean(a.address1.trim() && a.city.trim() && a.zip.trim());
}

/** Au moins un article retenu ou proposé est à livrer. */
export function shipsGoods(s: { groups: { items: { requiresShipping?: boolean }[] }[] }) {
  return s.groups.some((g) => g.items.some((i) => i.requiresShipping !== false));
}

/**
 * L'adresse de livraison manque au devis et la commande devra la demander
 * (Cyril, 13/12/2026) : le client la donne en acceptant, l'architecte en
 * commandant directement. Elle n'empêche plus de préparer ni d'envoyer le
 * devis.
 */
export function needsDeliveryAddress(s: {
  shipping: { address1: string; city: string; zip: string };
  groups: { items: { requiresShipping?: boolean }[] }[];
}) {
  return shipsGoods(s) && !hasDeliveryAddress(s.shipping);
}

/**
 * Conditions essentielles d'une commande ferme (audit, constat 29) : tant
 * qu'elles manquent, le client ne peut donner qu'un accord de principe (une
 * remarque), jamais une acceptation avec obligation de paiement. Rend ce qui
 * manque, en mots, vide si tout est fixé. L'adresse de livraison n'en fait
 * plus partie (Cyril, 13/12/2026) : elle est demandée à la commande, avec
 * l'accord (needsDeliveryAddress).
 */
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
