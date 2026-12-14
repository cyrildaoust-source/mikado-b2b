import { expandLine } from "./lot";
export type ProPricing = {
  discount: number | null;
  className: string | null;
  show: boolean;
  marginAlert?: number | null;
};

export type PriceView = "htva" | "pro" | "tvac";
export const PRICE_VIEWS: PriceView[] = ["htva", "pro", "tvac"];
export const PRICE_VIEW_COOKIE = "prix_affiche";
export const PRO_COOKIE = "prix_pro";
export const DISPLAY_VAT = 21;

export const PRESENTATION_COOKIE = "presentation";
export function readPresentation(cookieHeader: string | null) {
  return (cookieHeader || "")
    .split(/;\s*/)
    .includes(`${PRESENTATION_COOKIE}=1`);
}
export function presentationBlocks(pathname: string) {
  const path = pathname.replace(/\/+$/, "");
  return (
    path === "/app" ||
    /^\/app\/(a-facturer|activite|cabinet|carnets|commandes|compte|devis|parrainage|utilisateurs|prix-pro)(\/|_|$)/.test(
      path,
    ) ||
    /^\/app\/quotes\/\d+\/(export|bordereau|carnet)$/.test(path)
  );
}

export function readPriceView(cookieHeader: string | null): PriceView {
  const parts = (cookieHeader || "").split(/;\s*/);
  const raw = parts
    .find((p) => p.startsWith(`${PRICE_VIEW_COOKIE}=`))
    ?.slice(PRICE_VIEW_COOKIE.length + 1);
  if (raw && (PRICE_VIEWS as string[]).includes(raw)) return raw as PriceView;
  return parts.includes(`${PRO_COOKIE}=1`) ? "pro" : "htva";
}

export function withTax(cents: number, rate = DISPLAY_VAT) {
  return Math.round((cents * (100 + rate)) / 100);
}

export function displayGross(net: number, rate = DISPLAY_VAT) {
  const factor = 1 + rate / 100;
  const exact = (net * (100 + rate)) / 100;
  const candidates: number[] = [];
  for (let g = Math.floor(exact) - 2; g <= Math.ceil(exact) + 2; g++)
    if (g >= 0 && Math.round(g / factor) === net) candidates.push(g);
  if (!candidates.length) return withTax(net, rate);
  const pick = (ok: (g: number) => boolean) => candidates.find(ok);
  return (
    pick((g) => g % 100 === 0) ??
    pick((g) => g % 10 === 0) ??
    candidates.reduce((a, b) =>
      Math.abs(b - exact) < Math.abs(a - exact) ? b : a,
    )
  );
}

export function viewPrice(
  cents: number,
  view: PriceView,
  pro: ProPricing | null | undefined,
): { cents: number; kind: string; pending?: boolean } {
  if (view === "tvac") return { cents: displayGross(cents), kind: "TVAC" };
  if (view === "pro" && pro) {
    if (pro.discount === null)
      return { cents, kind: "HTVA · prix pro à confirmer", pending: true };
    return { cents: proPrice(cents, pro.discount), kind: "HTVA · prix pro" };
  }
  return { cents, kind: "HTVA" };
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
    const parts = (l as L & { parts?: (L & { qty: number })[] }).parts;
    return {
      ...l,
      ...(catalogue ? { price: publicUnitPrice(l), priceConfirmed: true } : {}),
      ...(parts?.length
        ? {
            parts: parts.map(lock),
            price: parts.reduce((n, p) => n + lock(p).price * p.qty, 0),
          }
        : {}),
    };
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
