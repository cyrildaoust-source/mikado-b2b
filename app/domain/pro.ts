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
  /** Remise de la classe en pour cent ; null quand l'architecte n'a pas de classe. */
  discount: number | null;
  className: string | null;
  /** L'architecte a choisi d'afficher ses prix pro (vue « pro »). */
  show: boolean;
  /** Constat 14 : seuil privé d'alerte de marge du bureau, en %. */
  marginAlert?: number | null;
};

/**
 * Prix affiché dans le portail, choisi dans la barre du haut (Cyril,
 * 26/11/2026) : prix public HTVA, prix pro HTVA, ou prix public TVAC. Un
 * réglage de l'appareil : le devis et le PDF ne changent pas.
 */
export type PriceView = "htva" | "pro" | "tvac";
export const PRICE_VIEWS: PriceView[] = ["htva", "pro", "tvac"];
export const PRICE_VIEW_COOKIE = "prix_affiche";
/** Ancien interrupteur « Mes prix pro », relu pour ne pas perdre le choix. */
export const PRO_COOKIE = "prix_pro";
/** TVA du prix public affiché TVAC : le taux belge des meubles et luminaires. */
export const DISPLAY_VAT = 21;

/**
 * Constat 13 : mode présentation, devant un client. Il reste actif jusqu'à
 * une sortie explicite ; pendant ce temps, ni prix d'achat, ni classe, ni
 * remise, ni autres clients ne s'affichent.
 */
export const PRESENTATION_COOKIE = "presentation";
export function readPresentation(cookieHeader: string | null) {
  return (cookieHeader || "")
    .split(/;\s*/)
    .includes(`${PRESENTATION_COOKIE}=1`);
}
/**
 * Pages fermées en mode présentation : elles listent d'autres clients, des
 * montants au prix pro ou le statut du compte. Le catalogue, les marques, les
 * matières, la sélection et le devis ouvert restent accessibles.
 */
export function presentationBlocks(pathname: string) {
  const path = pathname.replace(/\/+$/, "");
  return (
    path === "/app" ||
    /^\/app\/(a-facturer|activite|cabinet|carnets|commandes|compte|demandes|devis|parrainage|utilisateurs|prix-pro)(\/|_|$)/.test(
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
  if (isOneOf(PRICE_VIEWS, raw)) return raw;
  return parts.includes(`${PRO_COOKIE}=1`) ? "pro" : "htva";
}

export function withTax(cents: number, rate = DISPLAY_VAT) {
  return Math.round((cents * (100 + rate)) / 100);
}

/**
 * Prix TVAC d'origine retrouvé depuis le prix HTVA du catalogue. Shopify
 * donne des prix TVAC (55,00 €) ; le catalogue les divise par 1,21 et arrondit
 * (45,45 €). Remultiplier donnait 54,99 € : un prix qui n'est pas celui de la
 * boutique. Parmi les montants TVAC qui redonnent ce même HTVA, on garde un
 * euro rond, sinon une dizaine de centimes, sinon le plus proche du calcul.
 */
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
): ViewedPrice {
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

/** Prix pro à afficher, ou null (option coupée, pas de remise connue). */
export function shownProPrice(
  pro: ProPricing | null | undefined,
  cents: number,
) {
  if (!pro?.show || pro.discount === null) return null;
  return proPrice(cents, pro.discount);
}

/** Prix public HTVA d'une ligne du catalogue, même si l'architecte a changé son prix. */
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
  /** Lot : ses produits, comptés chacun à son prix du catalogue. */
  parts?: MerchLine[];
};

/**
 * Marchandise du devis au prix public HTVA : produits retenus et options
 * cochées, comme la base de la livraison. Sans livraison ni prestations, qui
 * ne prennent pas la remise pro.
 */
export function publicMerchandise(s: {
  groups: { id: string; selected: string; items: MerchLine[] }[];
  extras: (MerchLine & { selected: boolean; parent?: string | null })[];
}) {
  // Lignes saisies à la main exclues : Mikado Deco ne les fournit pas
  // (Cyril, 27/11/2026).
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

/** Ligne dont le prix vient du catalogue (prix Shopify connu et lisible). */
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

/**
 * Compte architecte : il ne choisit pas les prix du catalogue (Cyril,
 * 26/11/2026). Les produits gardent le prix public de Shopify. La remise par
 * ligne reste : c'est la remise que l'architecte fait à son client, à lui de
 * voir, distincte de la remise de palier de Mikado Deco. Appliqué par le
 * serveur à chaque enregistrement.
 */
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

/**
 * Montant que Mikado Deco facture à l'architecte, avec la même règle d'arrondi
 * que l'écran : le prix pro est arrondi ligne par ligne, puis additionné (deux
 * lignes à 11,11 € avec 12 % : 9,78 + 9,78 = 19,56 €). La livraison (3 % ou
 * 5 %) se calcule sur cette marchandise remisée ; les prestations n'y entrent
 * pas. TVA par taux, arrondie une fois par taux, comme le devis.
 */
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
  // Produits du catalogue seulement : une ligne saisie à la main n'est pas
  // fournie par Mikado Deco et ne lui est pas facturée (Cyril, 27/11/2026).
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
