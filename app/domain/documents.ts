// Présentations PDF d'un même devis (Cyril, 10/12/2026) : une présentation
// inspiration, le devis commercial et une fiche de commande fournisseur, avec
// leurs réglages (couverture, photos, descriptions, références, sous-totaux,
// détail des prix). Rien n'est enregistré : les réglages voyagent dans l'adresse
// du PDF, et le devis commercial aux réglages d'origine reste le PDF figé.
import { isOneOf } from "./one-of";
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
  cover: boolean;
  images: ImageSize;
  descriptions: boolean;
  references: boolean;
  subtotals: boolean;
  prices: PriceDetail;
  alternatives: boolean;
  moodboard: boolean;
  groupBy: Grouping;
};
export type OptionKey = keyof DocumentOptions;

type Model = {
  title: string;
  summary: string;
  file: string;
  landscape: boolean;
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
  return isOneOf(DOCUMENT_KINDS, v);
}

const BOOLEAN_KEYS = ["cover", "descriptions", "references", "subtotals", "alternatives", "moodboard"] as const;

export function readOptions(kind: DocumentKind, params: URLSearchParams): DocumentOptions {
  const m = DOCUMENT_MODELS[kind];
  const o: DocumentOptions = { ...m.defaults };
  for (const k of BOOLEAN_KEYS) {
    const v = params.get(k);
    if (m.options.includes(k) && (v === "1" || v === "0")) o[k] = v === "1";
  }
  const images = params.get("images");
  if (m.options.includes("images") && isOneOf(m.images, images)) o.images = images;
  const prices = params.get("prices");
  if (m.options.includes("prices") && isOneOf(m.prices, prices)) o.prices = prices;
  const groupBy = params.get("groupBy");
  if (m.options.includes("groupBy") && isOneOf(GROUPINGS, groupBy)) o.groupBy = groupBy;
  return o;
}

export function optionsQuery(kind: DocumentKind, o: DocumentOptions): string {
  const m = DOCUMENT_MODELS[kind];
  const p = new URLSearchParams();
  for (const k of m.options) {
    const v = o[k];
    if (v === m.defaults[k]) continue;
    p.set(k, v === true ? "1" : v === false ? "0" : v);
  }
  return p.toString();
}

export function isFrozenLayout(kind: DocumentKind, o: DocumentOptions) {
  if (kind !== "commercial") return false;
  const d = DOCUMENT_MODELS.commercial.defaults;
  return DOCUMENT_MODELS.commercial.options.every((k) => o[k] === d[k]);
}

export function showsSubtotals(o: DocumentOptions) {
  return o.prices === "lines" ? o.subtotals : o.prices === "rooms";
}

const ENTITIES: ReadonlyMap<string, string> = new Map(Object.entries({
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", eacute: "é", egrave: "è",
  agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", rsquo: "’", lsquo: "‘", hellip: "…",
  laquo: "«", raquo: "»", ndash: "–", mdash: "—", deg: "°", times: "×",
}));

export function plainText(html: string, max = 420): string {
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6])>|<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "· ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (all, n: string) => ENTITIES.get(n.toLowerCase()) ?? all)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("\n"));
  return `${cut.slice(0, at > max * 0.6 ? at : max).trim()}…`;
}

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
  options: Line[];
  total: number;
};
export type Room = { id: string; title: string; products: RoomProduct[]; total: number };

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
  lot?: string;
  option?: boolean;
};
export type SupplierGroup = { title: string; rows: SupplierRow[]; units: number };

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

export function documentFileName(number: string, kind: DocumentKind, version: string) {
  return `${number} ${DOCUMENT_MODELS[kind].file} ${version}`.replace(/[\\/:*?"<>|]+/g, "-").trim();
}
