import { expandLine } from "./lot";
import { isOneOf } from "./one-of";
/**
 * Prix pro de l'architecte : le prix public moins la remise de sa classe
 * (palier). C'est la seule réduction du portail pro, sans promotion ni autre
 * remise (Cyril, 26/11/2026). Un pourcentage donne le même résultat HTVA ou
 * TVAC. L'affichage est un choix de l'architecte : il ne change ni le devis
 * ni le PDF.
 */
export type ProPricing = {
  discount: number | null;
  className: string | null;
  show: boolean;
  marginAlert?: number | null;
};

export type PriceView = "htva" | "pro" | "tvac";
export const PRICE_VIEWS: PriceView[] = ["htva", "pro", "tvac"];
export const PRICE_VIEW_COOKIE = "prix_affiche";
export const LEGACY_PRO_COOKIE = "prix_pro";
export const DISPLAY_VAT = 21;

export function readPriceView(cookieHeader: string | null): PriceView {
  const parts = (cookieHeader || "").split(/;\s*/);
  const raw = parts
    .find((p) => p.startsWith(`${PRICE_VIEW_COOKIE}=`))
    ?.slice(PRICE_VIEW_COOKIE.length + 1);
  if (isOneOf(PRICE_VIEWS, raw)) return raw;
  return parts.includes(`${LEGACY_PRO_COOKIE}=1`) ? "pro" : "htva";
}

export function withTax(cents: number, rate = DISPLAY_VAT) {
  return Math.round((cents * (100 + rate)) / 100);
}

export function shopGrossFromNet(net: number, rate = DISPLAY_VAT) {
  const factor = 1 + rate / 100;
  const exact = (net * (100 + rate)) / 100;
  const roundTrips: number[] = [];
  for (let gross = Math.floor(exact) - 2; gross <= Math.ceil(exact) + 2; gross++)
    if (gross >= 0 && Math.round(gross / factor) === net) roundTrips.push(gross);
  if (!roundTrips.length) return withTax(net, rate);
  return (
    roundTrips.find((g) => g % 100 === 0) ??
    roundTrips.find((g) => g % 10 === 0) ??
    roundTrips.reduce((a, b) =>
      Math.abs(b - exact) < Math.abs(a - exact) ? b : a,
    )
  );
}

/**
 * Prix catalogue (public HTVA) dans la vue choisie. Sans remise connue, la
 * vue pro garde le prix public et le dit.
 */
/** Prix figé d'une ligne de catalogue, et ses produits de lot. */
type LockedPrice<L> = { price?: number; priceConfirmed?: boolean; parts?: L[] };

export type ViewedPrice = { cents: number; kind: string; pending?: boolean };

export function viewPrice(
  cents: number,
  view: PriceView,
  pro: ProPricing | null | undefined,
  gross?: number,
): ViewedPrice {
  if (view === "tvac") return { cents: gross ?? shopGrossFromNet(cents), kind: "TVAC" };
  if (view === "pro" && pro) {
    if (pro.discount === null)
      return { cents, kind: "HTVA · prix pro à confirmer", pending: true };
    return { cents: proPrice(cents, pro.discount), kind: "HTVA · prix pro" };
  }
  return { cents, kind: "HTVA" };
}

/** Fiche produit, hors livraison. Les arrondis portent sur la ligne entière. */
export function productSubtotal(
  variant: { price: number; shopGross: number | null; taxable: boolean },
  qty: number,
  view: PriceView,
  pro: ProPricing | null,
): ViewedPrice | null {
  const { price, shopGross, taxable } = variant;
  if (!taxable || price <= 0 || !Number.isInteger(qty) || qty < 1 || qty > 10000) return null;
  const net = price * qty;
  const gross = shopGross === null ? withTax(net) : shopGross * qty;
  if (!Number.isSafeInteger(net) || !Number.isSafeInteger(gross) || gross <= 0) return null;
  // proBilling applique la remise au prix HTVA unitaire multiplié par la quantité.
  if (view === "pro" && pro)
    return pro.discount === null ? null : viewPrice(net, view, pro);
  // Comme lineTotal, retirer la TVA incluse du TVAC Shopify d'origine.
  const line = shopGross === null ? net : gross - Math.round(gross * DISPLAY_VAT / (100 + DISPLAY_VAT));
  return viewPrice(line, view, pro, gross);
}

export function proPrice(cents: number, discount: number) {
  return Math.round((cents * (100 - discount)) / 100);
}

export function shownProPrice(
  pro: ProPricing | null | undefined,
  cents: number,
) {
  if (!pro?.show || pro.discount === null) return null;
  return proPrice(cents, pro.discount);
}

export function publicUnitPrice(l: {
  price: number;
  sourcePrice: number | null;
  sourceIncludesTax: boolean;
  sourceVatRate: number | null;
}) {
  if (l.sourcePrice === null) return l.price;
  return l.sourceIncludesTax && l.sourceVatRate
    ? Math.round(l.sourcePrice / (1 + l.sourceVatRate / 100))
    : l.sourcePrice;
}

type MerchLine = Parameters<typeof publicUnitPrice>[0] & {
  id: string;
  qty: number;
  discount?: number;
  chargePercent?: number | null;
  parts?: MerchLine[];
};

export function publicMerchandise(s: {
  groups: { id: string; selected: string; items: MerchLine[] }[];
  extras: (MerchLine & { selected: boolean; parent?: string | null })[];
}) {
  const unit = (l: MerchLine) =>
    isCataloguePrice(l) ? publicUnitPrice(l) * l.qty : 0;
  return (
    s.groups.reduce((n, g) => {
      const l = g.items.find((i) => i.id === g.selected);
      return n + (l ? expandLine(l).reduce((m, p) => m + unit(p), 0) : 0);
    }, 0) +
    s.extras
      .filter(
        (e) =>
          e.selected &&
          (e.chargePercent ?? null) === null &&
          s.groups.some((g) => g.id === e.parent),
      )
      .reduce((n, e) => n + unit(e), 0)
  );
}

export function isCataloguePrice(l: Parameters<typeof publicUnitPrice>[0]) {
  return (
    l.sourcePrice !== null && (!l.sourceIncludesTax || l.sourceVatRate !== null)
  );
}

type PricedLine = Parameters<typeof publicUnitPrice>[0] & {
  discount: number;
  variantId: string | null;
  priceConfirmed: boolean;
};

export function lockPrices<
  S extends { groups: { items: L[] }[]; extras: L[] },
  L extends PricedLine,
>(s: S): S {
  const lock = (l: L): L => {
    const catalogue = isCataloguePrice(l);
    // SAFETY: une ligne de devis peut porter des produits de lot, de même forme qu'elle.
    const parts = (l as L & { parts?: (L & { qty: number })[] }).parts;
    const locked: LockedPrice<L> = {};
    if (catalogue) {
      locked.price = publicUnitPrice(l);
      locked.priceConfirmed = true;
    }
    // Lot : chaque produit garde son prix du catalogue, le lot en fait la somme.
    if (parts?.length) {
      locked.parts = parts.map(lock);
      locked.price = parts.reduce((n, p) => n + lock(p).price * p.qty, 0);
    }
    return { ...l, ...locked };
  };
  return {
    ...s,
    groups: s.groups.map((g) => ({ ...g, items: g.items.map(lock) })),
    extras: s.extras.map(lock),
  };
}

export function proBilling(
  s: {
    groups: { id: string; selected: string; items: MerchLine[] }[];
    extras: (MerchLine & {
      selected: boolean;
      parent?: string | null;
      deliveryFee?: boolean;
      taxable?: boolean;
      vatRate?: number | null;
    })[];
  },
  discount: number,
) {
  type Taxed = MerchLine & { taxable?: boolean; vatRate?: number | null };
  const lines: Taxed[] = [
    ...s.groups.flatMap((g) => {
      const l = g.items.find((i) => i.id === g.selected);
      // SAFETY: expandLine garde les champs de taxe de la ligne.
      return l ? (expandLine(l) as Taxed[]) : [];
    }),
    ...s.extras.filter(
      (e) =>
        e.selected &&
        (e.chargePercent ?? null) === null &&
        s.groups.some((g) => g.id === e.parent),
    ),
  ].filter(isCataloguePrice);
  const bins = new Map<number, number>();
  const add = (
    l: { taxable?: boolean; vatRate?: number | null },
    cents: number,
  ) => {
    if (l.taxable === false) return;
    const rate = l.vatRate ?? DISPLAY_VAT;
    bins.set(rate, (bins.get(rate) || 0) + cents);
  };
  let merchandisePublic = 0;
  let merchandisePro = 0;
  for (const l of lines) {
    const pub = publicUnitPrice(l) * l.qty;
    const pro = proPrice(pub, discount);
    merchandisePublic += pub;
    merchandisePro += pro;
    add(l, pro);
  }
  const fee = s.extras.find((e) => e.deliveryFee && e.selected);
  const deliveryPercent = fee?.chargePercent ?? 0;
  const delivery = Math.round((merchandisePro * deliveryPercent) / 100);
  if (fee) add(fee, delivery);
  const net = merchandisePro + delivery;
  const tax = [...bins].reduce(
    (n, [rate, cents]) => n + Math.round((cents * rate) / 100),
    0,
  );
  return {
    discount,
    merchandisePublic,
    merchandisePro,
    deliveryPercent,
    delivery,
    net,
    tax,
    gross: net + tax,
  };
}
