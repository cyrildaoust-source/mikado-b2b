// Présentations PDF d'un même devis (Cyril, 10/12/2026) : une présentation
// inspiration, le devis commercial et une fiche de commande fournisseur, avec
// leurs réglages (couverture, photos, descriptions, références, sous-totaux,
// détail des prix). Rien n'est enregistré : les réglages voyagent dans l'adresse
// du PDF, et le devis commercial aux réglages d'origine reste le PDF figé.
import { expandLine, lineTotal, quoteSections, type Line, type QuoteState } from "./quote";
import { findDimensions, splitFinish } from "./site-sheet";

export const DOCUMENT_KINDS = ["inspiration", "commercial", "fournisseur"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const IMAGE_SIZES = ["none", "small", "large"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];
export const PRICE_DETAILS = ["lines", "rooms", "total", "none"] as const;
export type PriceDetail = (typeof PRICE_DETAILS)[number];
export const GROUPINGS = ["brand", "room"] as const;
export type Grouping = (typeof GROUPINGS)[number];

export type DocumentOptions = {
  /** Page de couverture. */
  cover: boolean;
  /** Photos des produits. */
  images: ImageSize;
  /** Descriptions Shopify des produits du catalogue. */
  descriptions: boolean;
  /** Références (SKU). */
  references: boolean;
  /** Sous-totaux et sommaire par pièce (prix par ligne seulement). */
  subtotals: boolean;
  /** Ce que le document dit des prix. */
  prices: PriceDetail;
  /** Alternatives et options non retenues. */
  alternatives: boolean;
  /** Planches du mood board, pièce par pièce. */
  moodboard: boolean;
  /** Fiche fournisseur : classement par marque ou par pièce. */
  groupBy: Grouping;
};
export type OptionKey = keyof DocumentOptions;

type Model = {
  title: string;
  /** Une phrase, sous le titre, dans la fenêtre de choix. */
  summary: string;
  /** Nom de fichier : « D2026-014 inspiration R2.pdf ». */
  file: string;
  landscape: boolean;
  /** Réglages proposés, dans l'ordre de la fenêtre. */
  options: OptionKey[];
  images: ImageSize[];
  prices: PriceDetail[];
  defaults: DocumentOptions;
};

const base: DocumentOptions = {
  cover: false,
  images: "small",
  descriptions: false,
  references: true,
  subtotals: true,
  prices: "lines",
  alternatives: true,
  moodboard: false,
  groupBy: "brand",
};

export const DOCUMENT_MODELS: Record<DocumentKind, Model> = {
  inspiration: {
    title: "Présentation inspiration",
    summary: "Grandes photos, planches du mood board et budget par pièce, pour présenter le projet.",
    file: "inspiration",
    landscape: true,
    options: ["cover", "moodboard", "images", "descriptions", "references", "prices"],
    images: ["small", "large"],
    prices: ["lines", "rooms", "total", "none"],
    defaults: { ...base, cover: true, images: "large", descriptions: true, references: false, prices: "rooms", alternatives: false, moodboard: true },
  },
  commercial: {
    title: "Devis commercial",
    summary: "Produits, finitions, alternatives, quantités, prix et conditions : le devis à signer.",
    file: "devis",
    landscape: false,
    options: ["cover", "images", "descriptions", "references", "alternatives", "prices", "subtotals"],
    images: ["none", "small", "large"],
    prices: ["lines", "rooms", "total"],
    defaults: base,
  },
  fournisseur: {
    title: "Fiche de commande fournisseur",
    summary: "Références, finitions et configurations retenues, classées par marque, sans aucun prix.",
    file: "fiche fournisseur",
    landscape: false,
    options: ["groupBy", "images", "descriptions"],
    images: ["none", "small"],
    prices: ["none"],
    defaults: { ...base, prices: "none", alternatives: false, subtotals: false },
  },
};

export const OPTION_LABELS: Record<OptionKey, string> = {
  cover: "Page de couverture",
  images: "Photos des produits",
  descriptions: "Descriptions des produits",
  references: "Références des produits",
  subtotals: "Sous-totaux par pièce",
  prices: "Détail des prix",
  alternatives: "Alternatives et options non retenues",
  moodboard: "Planches du mood board",
  groupBy: "Classer par",
};
export const IMAGE_LABELS: Record<ImageSize, string> = {
  none: "Sans photo",
  small: "Petites",
  large: "Grandes",
};
export const PRICE_LABELS: Record<PriceDetail, string> = {
  lines: "Prix par produit",
  rooms: "Total par pièce",
  total: "Total du projet seulement",
  none: "Sans prix",
};
export const GROUPING_LABELS: Record<Grouping, string> = {
  brand: "Marque",
  room: "Pièce",
};

export function isDocumentKind(v: unknown): v is DocumentKind {
  return typeof v === "string" && (DOCUMENT_KINDS as readonly string[]).includes(v);
}

const BOOLEAN_KEYS = ["cover", "descriptions", "references", "subtotals", "alternatives", "moodboard"] as const;

/** Réglages lus dans l'adresse ; une valeur inconnue ou non proposée garde le défaut du modèle. */
export function readOptions(kind: DocumentKind, params: URLSearchParams): DocumentOptions {
  const m = DOCUMENT_MODELS[kind];
  const o: DocumentOptions = { ...m.defaults };
  for (const k of BOOLEAN_KEYS) {
    const v = params.get(k);
    if (m.options.includes(k) && (v === "1" || v === "0")) o[k] = v === "1";
  }
  const images = params.get("images") as ImageSize | null;
  if (m.options.includes("images") && images && m.images.includes(images)) o.images = images;
  const prices = params.get("prices") as PriceDetail | null;
  if (m.options.includes("prices") && prices && m.prices.includes(prices)) o.prices = prices;
  const groupBy = params.get("groupBy") as Grouping | null;
  if (m.options.includes("groupBy") && groupBy && (GROUPINGS as readonly string[]).includes(groupBy)) o.groupBy = groupBy;
  return o;
}

/** Réglages en paramètres d'adresse : seuls ceux qui diffèrent du défaut. */
export function optionsQuery(kind: DocumentKind, o: DocumentOptions): string {
  const m = DOCUMENT_MODELS[kind];
  const p = new URLSearchParams();
  for (const k of m.options) {
    const v = o[k];
    if (v === m.defaults[k]) continue;
    p.set(k, typeof v === "boolean" ? (v ? "1" : "0") : v);
  }
  return p.toString();
}

/** Le devis commercial aux réglages d'origine est le PDF figé de la révision. */
export function isFrozenLayout(kind: DocumentKind, o: DocumentOptions) {
  if (kind !== "commercial") return false;
  const d = DOCUMENT_MODELS.commercial.defaults;
  return DOCUMENT_MODELS.commercial.options.every((k) => o[k] === d[k]);
}

/** Les sous-totaux n'ont de sens qu'avec le prix de chaque produit. */
export function showsSubtotals(o: DocumentOptions) {
  return o.prices === "lines" ? o.subtotals : o.prices === "rooms";
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", eacute: "é", egrave: "è",
  agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", rsquo: "’", lsquo: "‘", hellip: "…",
  laquo: "«", raquo: "»", ndash: "–", mdash: "—", deg: "°", times: "×",
};

/**
 * Description Shopify en texte : balises retirées, paragraphes gardés, coupée
 * au dernier mot entier avant `max` caractères.
 */
export function plainText(html: string, max = 420): string {
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6])>|<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "· ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (all, n: string) => ENTITIES[n.toLowerCase()] ?? all)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("\n"));
  return `${cut.slice(0, at > max * 0.6 ? at : max).trim()}…`;
}

/** Photo admise dans un document : CDN Shopify ou image intégrée (démo, mood board). */
export function documentImage(src: string | undefined | null): string {
  if (!src) return "";
  if (/^data:image\/(png|jpeg|webp|svg\+xml)[;,]/.test(src)) return src;
  try {
    const u = new URL(src);
    return u.protocol === "https:" && u.hostname === "cdn.shopify.com" ? src : "";
  } catch {
    return "";
  }
}

export type RoomProduct = {
  line: Line;
  produit: string;
  finition: string;
  /** Options retenues rattachées au produit. */
  options: Line[];
  /** Montant du produit et de ses options retenues, HTVA. */
  total: number;
};
export type Room = { id: string; title: string; products: RoomProduct[]; total: number };

/** Pièces et produits retenus (choix du client ou proposition de base), avec leur budget HTVA. */
export function retainedRooms(s: QuoteState): Room[] {
  return quoteSections(s).map((section) => {
    const products = section.groups.flatMap((g) => {
      const line = g.items.find((i) => i.id === g.selected);
      if (!line) return [];
      const options = s.extras.filter((e) => e.selected && e.parent === g.id && !e.deliveryFee);
      return [{
        line,
        ...splitFinish(line.name),
        options,
        total: lineTotal(line) + options.reduce((a, e) => a + lineTotal(e), 0),
      }];
    });
    return { id: section.id, title: section.title, products, total: products.reduce((a, p) => a + p.total, 0) };
  });
}

export type SupplierRow = {
  piece: string;
  marque: string;
  produit: string;
  finition: string;
  reference: string;
  quantite: number;
  dimensions: string;
  image: string;
  detail: string;
  /** Lot : le nom du lot dont l'article fait partie. */
  lot?: string;
  option?: boolean;
};
export type SupplierGroup = { title: string; rows: SupplierRow[]; units: number };

/**
 * Articles à commander : produit retenu par groupe, lots dépliés en articles
 * (un lot n'est pas une référence fournisseur), options cochées. Sans prix, sans
 * livraison ni prestation.
 */
export function supplierRows(s: QuoteState): SupplierRow[] {
  const rows: SupplierRow[] = [];
  const row = (piece: string, l: Omit<Line, "parts">, extra: Partial<SupplierRow> = {}): SupplierRow => ({
    piece,
    marque: (l.vendor ?? "").trim(),
    ...splitFinish(l.name),
    reference: l.sku ?? "",
    quantite: l.qty,
    dimensions: findDimensions(l.name, l.detail ?? ""),
    image: l.image ?? "",
    detail: l.detail ?? "",
    ...extra,
  });
  for (const section of quoteSections(s))
    for (const g of section.groups) {
      const l = g.items.find((i) => i.id === g.selected);
      if (!l) continue;
      if (l.parts?.length) for (const p of expandLine(l)) rows.push(row(section.title, p, { lot: l.name }));
      else rows.push(row(section.title, l));
      for (const e of s.extras.filter((x) => x.selected && x.parent === g.id && !x.deliveryFee))
        if (e.variantId) rows.push(row(section.title, e, { option: true }));
    }
  return rows;
}

const WITHOUT_BRAND = "Sans marque";

/** Articles par marque (ordre alphabétique, « Sans marque » à la fin) ou par pièce (ordre du devis). */
export function supplierGroups(s: QuoteState, by: Grouping): SupplierGroup[] {
  const map = new Map<string, SupplierRow[]>();
  for (const r of supplierRows(s)) {
    const key = by === "brand" ? r.marque || WITHOUT_BRAND : r.piece;
    map.set(key, [...(map.get(key) ?? []), r]);
  }
  const groups = [...map.entries()].map(([title, rows]) => ({
    title,
    rows,
    units: rows.reduce((a, r) => a + r.quantite, 0),
  }));
  if (by === "brand")
    groups.sort((a, b) =>
      a.title === WITHOUT_BRAND ? 1 : b.title === WITHOUT_BRAND ? -1 : a.title.localeCompare(b.title, "fr"),
    );
  return groups;
}

/** Jusqu'à `n` photos différentes des produits retenus, pour la couverture. */
export function coverPhotos(s: QuoteState, n = 3): string[] {
  const out: string[] = [];
  for (const room of retainedRooms(s))
    for (const p of room.products) {
      const src = documentImage(p.line.image || p.line.parts?.find((x) => x.image)?.image);
      if (src && !out.some((o) => o.split("?")[0] === src.split("?")[0])) out.push(src);
      if (out.length >= n) return out;
    }
  return out;
}

/** « D2026-014 inspiration R2 » : nom de fichier sans caractère interdit. */
export function documentFileName(number: string, kind: DocumentKind, version: string) {
  return `${number} ${DOCUMENT_MODELS[kind].file} ${version}`.replace(/[\\/:*?"<>|]+/g, "-").trim();
}
