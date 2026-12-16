import { csvCell } from "./csv";
import { isOneOf } from "./one-of";
import { lineText, rawText, type FormFields, type FormValue } from "./form-value";
import { decodeJson, listOf, objectOf, type Json } from "./json-tree";
import { HAY } from "./hay-samples";
/**
 * Échantillons en main (11/12/2026) : ce que Mikado Deco a au magasin d'Uccle,
 * marque par marque. La liste se remplit depuis le catalogue : pour un tapis
 * ou un tissu, un modèle et une couleur (« Lucens · Acier ») ; pour le reste
 * (Vitra), une finition valable pour toute la marque (« Placage bois · Noyer
 * naturel »). Les architectes voient la liste, et la fiche du catalogue dit
 * quand la finition choisie est au magasin. Fonctions pures, sans base ni réseau.
 */

export const STOCK_KINDS = ["morceau", "carte", "nuancier", "finition", "autre"] as const;
export type StockKind = (typeof STOCK_KINDS)[number];

export const KIND_LABELS: Record<StockKind, string> = {
  morceau: "Morceau de tapis",
  carte: "Carte de tissu",
  nuancier: "Nuancier",
  finition: "Échantillon de finition",
  autre: "Autre",
};

export const parseKind = (v: FormValue | Json): StockKind =>
  isOneOf(STOCK_KINDS, v) ? v : "autre";

export const PRIORITY_VENDORS = ["Linie Design", "Vitra", "Kvadrat", "HAY", "Fermob"];

export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const clean = lineText;

export const isModelType = (productType: string) =>
  /tapis|tissu|textile|rideau|moquette|revetement mural|papier peint/.test(norm(productType));

const NOT_A_FINISH =
  /^(title|taille|tailles|dimensions?|format|forme|hauteur|diametre|longueur|largeur|profondeur|patin|patins|quantite|lot|nombre de places|version|modele|configuration|cote|accoudoir|accoudoirs)$/;

export const isFinishOption = (name: string) => !NOT_A_FINISH.test(norm(name));

const DIMENSIONS = /\s+(?:ø\s*)?\d+(?:[.,]\d+)?(?:\s*[×x]\s*\d+(?:[.,]\d+)?)*\s*(?:cm|mm|m)\s*$/i;

export function modelOf(title: string, productType = "") {
  let t = title.replace(/\s+/g, " ").trim();
  const type = productType.trim();
  if (type && norm(t).startsWith(norm(type) + " ")) t = t.slice(type.length).trim();
  else if (/^tapis\s/i.test(t)) t = t.replace(/^tapis\s+(de couloir\s+)?/i, "");
  return t.replace(DIMENSIONS, "").trim();
}

export type CatalogLike = {
  title: string;
  productType: string;
  options: { name: string; values: string[] }[];
};

export type Proposal = {
  model: string;
  finish: string;
  group: string;
  kind: StockKind;
};

function splitOption(o: { name: string; values: string[] }) {
  const names = o.name.split(/\s+-\s+/);
  if (names.length < 2) return [{ name: o.name, values: o.values }];
  return names.map((name, i) => ({
    name,
    values: o.values.map((v) => v.split(/\s+-\s+/)[i] ?? "").filter(Boolean),
  }));
}

/**
 * Tissus d'éditeur vendus en fiches séparées (« Fauteuil Amoebe Volo ») : la
 * couleur de la fiche est celle du tissu, l'échantillon est une carte de ce
 * tissu. Noms relevés sur les fiches Vitra du 12/12/2026, les plus longs d'abord.
 */
export const FABRICS: ReadonlyMap<string, string[]> = new Map(Object.entries({
  vitra: [
    "Laser RE", "Cosy 2", "Iroko 2", "Fiord 2", "Volo", "Tonus", "Hola", "Cento", "Laser",
    "Hopsak", "Twill", "Plano", "Track", "Flocca", "Checker", "Dumet", "Credo", "Mello",
    "Dinamica", "Corsaro", "Nubia", "Rivo", "Aura", "Cura",
  ],
}));

const wordIn = (hay: string, word: string) =>
  ` ${norm(hay).replace(/[^a-z0-9]+/g, " ")} `.includes(` ${norm(word).replace(/[^a-z0-9]+/g, " ")} `);

export function fabricOf(vendor: string, title: string) {
  const list = [...(FABRICS.get(norm(vendor)) ?? [])].sort((a, b) => b.length - a.length);
  return list.find((f) => wordIn(title, f)) ?? "";
}

const FABRIC_COLOUR = /^(couleur|coloris|tissu|couleur (du )?tissu|revetement)$/;

export const stockKey = (model: string, finish: string) => `${norm(model)}|${norm(finish)}`;

export function proposalsOf(products: CatalogLike[], vendor = ""): Proposal[] {
  const out = new Map<string, Proposal>();
  const add = (p: Proposal) => {
    const k = stockKey(p.model, p.finish);
    if (p.finish && !out.has(k)) out.set(k, p);
  };
  for (const p of products) {
    const options = p.options.flatMap(splitOption).filter((o) => isFinishOption(o.name));
    if (isModelType(p.productType)) {
      const model = modelOf(p.title, p.productType);
      const colour = options[0];
      const kind: StockKind = /tapis/.test(norm(p.productType)) ? "morceau" : "carte";
      if (!model) continue;
      if (!colour) add({ model, finish: "—", group: model, kind });
      else for (const v of colour.values) add({ model, finish: v, group: model, kind });
    } else {
      const fabric = fabricOf(vendor, p.title);
      const colour = fabric ? options.find((o) => FABRIC_COLOUR.test(norm(o.name))) : undefined;
      if (colour)
        for (const v of colour.values) add({ model: fabric, finish: v, group: `Tissu ${fabric}`, kind: "carte" });
      for (const o of options)
        if (o !== colour)
          for (const v of o.values)
            if (v && v !== "Default Title") add({ model: "", finish: v, group: o.name, kind: "finition" });
    }
  }
  return [...out.values()].sort(
    (a, b) =>
      a.group.localeCompare(b.group, "fr", { sensitivity: "base" }) ||
      a.finish.localeCompare(b.finish, "fr", { sensitivity: "base", numeric: true }),
  );
}

export type StockRow = {
  vendor: string;
  model: string;
  finish: string;
  kind?: string;
};

export const KVADRAT = "Kvadrat";
export const KVADRAT_COLLECTIONS = [
  "Steelcut Trio", "Steelcut", "Hallingdal", "Remix", "Re-wool", "Canvas", "Fiord",
  "Clay", "Moss", "Vidar", "Gentle", "Sisu", "Fuse", "Mylla", "Tonus", "Sunniva",
  "Divina", "Molly", "Haku", "Harald", "Savanna", "Atlas", "Mode", "Ecriture",
  "Cifrado", "Raf", "Revive", "Coda", "Clara", "Field", "Medley", "Rime",
];
const KVADRAT_RE = new RegExp(
  `^(?:kvadrat\\s+)?(${KVADRAT_COLLECTIONS.map((c) => c.replace(/[-]/g, "\\$&")).join("|")})(?:\\s+(?:65|2|3|md|melange))?\\s+(\\d{2,4})$`,
  "i",
);

export function kvadratOf(value: string): { model: string; finish: string } | null {
  const m = KVADRAT_RE.exec(value.replace(/\s+/g, " ").trim());
  if (!m) return null;
  const model = KVADRAT_COLLECTIONS.find((c) => norm(c) === norm(m[1])) ?? m[1];
  return { model, finish: m[2].padStart(4, "0") };
}

export function kvadratProposals(products: CatalogLike[]): Proposal[] {
  const out = new Map<string, Proposal>();
  for (const p of products)
    for (const o of p.options)
      for (const v of o.values.flatMap((x) => x.split(/\s+-\s+/))) {
        const f = kvadratOf(v);
        if (f && !out.has(stockKey(f.model, f.finish)))
          out.set(stockKey(f.model, f.finish), { ...f, group: f.model, kind: "carte" });
      }
  return [...out.values()].sort(
    (a, b) => a.group.localeCompare(b.group, "fr", { sensitivity: "base" }) || a.finish.localeCompare(b.finish),
  );
}

type StockProduct = { vendor: string; title: string; productType: string };

type StockOption = { name: string; value: string };

/** Indexer les finitions demandées, puis parcourir une seule fois les échantillons de la marque et de Kvadrat. */
export function stockByVariant<R extends StockRow>(
  rows: R[],
  product: StockProduct,
  variants: { options: StockOption[] }[],
): R[][] {
  const matches: R[][] = variants.map(() => []);

  if (!rows.length) return matches;

  const values = new Map<string, Set<number>>();
  const kvadrat = new Map<string, Set<number>>();
  const index = (map: Map<string, Set<number>>, key: string, i: number) => {
    const found = map.get(key);

    if (found) found.add(i);
    else map.set(key, new Set([i]));
  };

  for (const [i, variant] of variants.entries()) {
    for (const { value } of variant.options) {
      index(values, norm(value), i);
      for (const part of value.split(/\s+-\s+/)) {
        index(values, norm(part), i);
        const fabric = kvadratOf(part);

        if (fabric) index(kvadrat, stockKey(fabric.model, fabric.finish), i);
      }
    }
  }

  const vendor = norm(product.vendor);
  const model = norm(modelOf(product.title, product.productType));
  const hasFabric = fabricOf(product.vendor, product.title) !== "";
  const kvadratVendor = norm(KVADRAT);

  for (const row of rows) {
    const brand = norm(row.vendor);
    const fabric = brand === kvadratVendor ? kvadrat.get(stockKey(row.model, row.finish)) : undefined;

    // Un tissu Kvadrat peut apparaître sur une fiche de n'importe quelle marque.
    if (fabric) {
      for (const i of fabric) matches[i].push(row);
    }

    if (brand !== vendor) continue;

    const sameModel = norm(row.model) === model;
    const card = row.kind === "carte" && hasFabric && wordIn(product.title, row.model);

    if (row.model && !sameModel && !card) continue;

    const finishes = row.finish === "—" && sameModel ? matches.keys() : values.get(norm(row.finish));

    if (!finishes) continue;
    for (const i of finishes) {
      if (!fabric?.has(i)) matches[i].push(row);
    }
  }

  return matches;
}

export function stockFor<R extends StockRow>(rows: R[], product: StockProduct, variantOptions: StockOption[]): R[] {
  return stockByVariant(rows, product, [{ options: variantOptions }])[0];
}

export type StockInput = {
  vendor: string;
  model: string;
  finish: string;
  kind: StockKind;
  group: string;
  reference: string;
  note: string;
};

/** Ligne saisie à la main, relue champ par champ ; null sans marque ni finition. */
export function parseStockInput(form: FormFields): StockInput | null {
  const vendor = clean(form.vendor, 150);
  const finish = clean(form.finish, 200);
  if (!vendor || !finish) return null;
  return {
    vendor,
    model: clean(form.model, 150),
    finish,
    kind: parseKind(form.kind),
    group: clean(form.group, 120),
    reference: clean(form.reference, 80),
    note: clean(form.note, 300),
  };
}

/** Lignes cochées dans la liste d'une marque (JSON « modèle|finition|groupe|type »). */
export function parseChecked(raw: FormValue): Proposal[] {
  const json = rawText(raw);
  const list = json === null ? null : listOf(decodeJson(json));
  if (!list) return [];
  const seen = new Set<string>();
  const out: Proposal[] = [];
  for (const x of list.slice(0, 3000)) {
    const o = objectOf(x);
    if (!o) continue;
    const finish = clean(o.finish, 200);
    const model = clean(o.model, 150);
    const k = stockKey(model, finish);
    if (!finish || seen.has(k)) continue;
    seen.add(k);
    out.push({ model, finish, group: clean(o.group, 120), kind: parseKind(o.kind) });
  }
  return out;
}

/** Fichier CSV (séparateur « ; », pour Excel en français) de la liste à remplir. */
export function stockCsv(
  vendor: string,
  rows: (Proposal & { held: boolean; reference?: string; note?: string })[],
) {
  const head = ["Marque", "Collection / groupe", "Modèle", "Coloris / finition", "Type d'échantillon", "En main (oui/non)", "Référence", "Note"];
  const lines = rows.map((r) =>
    [vendor, r.group, r.model, r.finish, KIND_LABELS[r.kind], r.held ? "oui" : "", r.reference ?? "", r.note ?? ""]
      .map(csvCell)
      .join(";"),
  );
  return "﻿" + [head.join(";"), ...lines].join("\r\n") + "\r\n";
}

export type ThumbProduct = {
  title: string;
  productType: string;
  options: { name: string; values: string[] }[];
  image: string;
  variants: { options: { name: string; value: string }[]; image: string }[];
};

const shopifyImage = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname === "cdn.shopify.com" ? s : "";
  } catch {
    return "";
  }
};

export function thumbsOf(products: ThumbProduct[], vendor: string, model: string) {
  const out = new Map<string, string>();
  const m = norm(model);
  if (!m) return out;
  const mine = products
    .filter((p) => norm(modelOf(p.title, p.productType)) === m || wordIn(p.title, model))
    .sort((a, b) => a.options.length - b.options.length);
  for (const p of mine) {
    const fabric = !isModelType(p.productType) && fabricOf(vendor, p.title) !== "";
    const finishes = p.options
      .flatMap(splitOption)
      .filter((o) => isFinishOption(o.name) && (!fabric || FABRIC_COLOUR.test(norm(o.name))))
      .map((o) => norm(o.name));
    const colour = finishes[0];
    if (!colour) {
      const img = shopifyImage(p.image);
      if (img && !out.has("—")) out.set("—", img);
      continue;
    }
    for (const v of p.variants) {
      const img = shopifyImage(v.image);
      if (!img) continue;
      const parts = v.options.flatMap((o) => {
        const names = o.name.split(/\s+-\s+/);
        const values = o.value.split(/\s+-\s+/);
        return names.length > 1 && names.length === values.length
          ? names.map((n, i) => ({ name: n, value: values[i] }))
          : [{ name: o.name, value: o.value }];
      });
      const hit = parts.find((o) => norm(o.name) === colour);
      if (hit && !out.has(norm(hit.value))) out.set(norm(hit.value), img);
    }
    const only = p.options.flatMap(splitOption).find((o) => norm(o.name) === colour);
    const img = shopifyImage(p.image);
    if (img && only?.values.length === 1 && !out.has(norm(only.values[0]))) out.set(norm(only.values[0]), img);
  }
  return out;
}

/**
 * Lien de la vignette d'un échantillon, ou "" sans photo possible. Vitra a sa
 * bibliothèque couleurs et matières : tissus, cuirs et finitions y ont leur
 * photo d'échantillon ; Fermob, son nuancier ; HAY, les pastilles de sa
 * Sample Box. Ailleurs, seuls les tissus et tapis ont une vignette. Le lien
 * passe par /app/echantillons/vignette, qui lit les données de marque.
 */
export function thumbUrl(r: { vendor: string; model: string; finish: string; kind?: string; group?: string }) {
  if (norm(r.vendor) === norm(KVADRAT)) {
    if (!r.model) return "";
    const q = new URLSearchParams({ marque: KVADRAT, modele: r.model, finition: r.finish });
    return `/app/echantillons/vignette?${q}`;
  }
  const brand = norm(r.vendor);
  const vitra = brand === "vitra";
  if (brand === "fermob" || (brand === "hay" && r.model)) {
    const q = new URLSearchParams({ marque: r.vendor, modele: r.model, finition: r.finish });
    return `/app/echantillons/vignette?${q}`;
  }
  if (brand === "hay") return "";
  if (!vitra && (!r.model || (r.kind !== "carte" && r.kind !== "morceau"))) return "";
  const q = new URLSearchParams({ marque: r.vendor, modele: r.model, finition: r.finish });
  if (vitra && !r.model && r.group) q.set("groupe", r.group);
  return `/app/echantillons/vignette?${q}`;
}

/**
 * Recherche du catalogue qui retrouve les produits d'un échantillon (Cyril,
 * 14/12/2026 : « depuis les matières, voir directement les produits qui y
 * sont liés »). La recherche Shopify lit aussi les valeurs d'options : un
 * tissu Kvadrat se trouve sur les fiches de toutes les marques par sa
 * collection et son numéro ; ailleurs, la marque, le modèle et la finition.
 * Ponctuation retirée : « poli/noir » devient deux mots.
 */
export function productsQuery(r: { vendor: string; model: string; finish: string }) {
  const finish = r.finish === "—" ? "" : r.finish;
  const words = norm(r.vendor) === norm(KVADRAT) ? [r.model, finish] : [r.vendor, r.model, finish];
  return words
    .join(" ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
}

export const productsHref = (r: { vendor: string; model: string; finish: string }) =>
  `/app/catalogue?${new URLSearchParams({ q: productsQuery(r) })}`;

export const MATERIAL_FAMILIES = ["Tissus", "Cuirs", "Tapis", "Bois", "Métal", "Plastiques", "Couleurs", "Autres"] as const;
export type MaterialFamily = (typeof MATERIAL_FAMILIES)[number];

export function materialFamily(r: { group: string; model: string; kind: string }): MaterialFamily {
  const g = norm(`${r.group} ${r.model}`);
  if (/cuir|leather|peau|sheepskin/.test(g)) return "Cuirs";
  if (r.kind === "morceau" || /tapis|rug|kelim/.test(g)) return "Tapis";
  if (r.kind === "carte" || /tissu|textile|fabric|velours|laine|lin\b|coton|rideau|revetement|coussin/.test(g)) return "Tissus";
  if (/bois|placage|hetre|chene|frene|noyer|pin\b|teck|erable|bouleau|valchromat|contreplaque/.test(g)) return "Bois";
  if (/metal|acier|alu|chrom|laiton|inox|fer\b|cuivre|bronze/.test(g)) return "Métal";
  if (/plastique|polypropylene|abs\b|polyamide|polycarbonate|resine/.test(g)) return "Plastiques";
  if (/couleur|coloris|teinte|laque|peinture|nuancier/.test(g)) return "Couleurs";
  return "Autres";
}

export function byFamily<R extends { group: string; model: string; kind: string }>(rows: R[]) {
  const out = new Map<MaterialFamily, Map<string, R[]>>();
  for (const r of rows) {
    const f = materialFamily(r);
    const groups = out.get(f) ?? new Map<string, R[]>();
    const g = r.group || r.model || "Finitions";
    groups.set(g, [...(groups.get(g) ?? []), r]);
    out.set(f, groups);
  }
  return MATERIAL_FAMILIES.flatMap((f) => {
    const family = out.get(f);
    if (!family) return [];
    const groups = [...family];
    return [{ family: f, count: groups.reduce((n, [, rs]) => n + rs.length, 0), groups }];
  });
}

/**
 * Marques de la page « Au magasin » : celles du catalogue, plus Kvadrat (ses
 * tissus sont sur les fiches des autres marques) et HAY (sa liste
 * d'échantillons existe sans fiche en ligne). Marques prioritaires d'abord
 * (Linie Design, Vitra, Kvadrat), puis l'ordre alphabétique.
 */
export function stockVendors(catalogue: string[]) {
  const vendors = [
    ...catalogue,
    ...[KVADRAT, HAY].filter((x) => !catalogue.some((v) => norm(v) === norm(x))),
  ];
  const rank = (v: string) => {
    const i = PRIORITY_VENDORS.findIndex((p) => norm(p) === norm(v));
    return i < 0 ? PRIORITY_VENDORS.length : i;
  };
  return vendors.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, "fr"));
}

/**
 * Propositions d'une marque croisées avec ce que le magasin a : chaque
 * proposition dit si elle est au magasin (`held`), et les échantillons
 * ajoutés à la main, hors propositions, forment `manual`.
 */
export function mergeStock<
  P extends { model: string; finish: string },
  S extends {
    id: number;
    key: string;
    model: string;
    finish: string;
    kind: string;
    reference: string;
    note: string;
  },
>(proposals: P[], stock: S[]) {
  const held = new Map(stock.map((r) => [r.key, r]));
  const shown = new Set(proposals.map((p) => stockKey(p.model, p.finish)));
  return {
    list: proposals.map((p) => {
      const h = held.get(stockKey(p.model, p.finish));
      return { ...p, held: !!h, reference: h?.reference ?? "", note: h?.note ?? "" };
    }),
    manual: stock.flatMap((r) =>
      shown.has(r.key)
        ? []
        : [
            {
              id: r.id,
              model: r.model,
              finish: r.finish,
              kind: parseKind(r.kind),
              reference: r.reference,
              note: r.note,
            },
          ],
    ),
  };
}
