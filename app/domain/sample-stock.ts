import { csvCell } from "./site-sheet";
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

export const parseKind = (v: unknown): StockKind =>
  typeof v === "string" && (STOCK_KINDS as readonly string[]).includes(v) ? (v as StockKind) : "autre";

/** Marques à remplir d'abord, dans l'ordre de Cyril. */
export const PRIORITY_VENDORS = ["Linie Design", "Vitra", "Kvadrat"];

/** Comparaison sans casse, accents ni espaces doubles. */
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Tapis, tissus, rideaux : l'échantillon porte un modèle et une couleur. */
export const isModelType = (productType: string) =>
  /tapis|tissu|textile|rideau|moquette|revetement mural|papier peint/.test(norm(productType));

/** Options qui ne sont pas une matière : taille, forme, patins… */
const NOT_A_FINISH =
  /^(title|taille|tailles|dimensions?|format|forme|hauteur|diametre|longueur|largeur|profondeur|patin|patins|quantite|lot|nombre de places|version|modele|configuration|cote|accoudoir|accoudoirs)$/;

export const isFinishOption = (name: string) => !NOT_A_FINISH.test(norm(name));

/** Dimensions en fin de titre : « 140 × 200 cm », « Ø 250 cm », « 80 x 250 cm ». */
const DIMENSIONS = /\s+(?:ø\s*)?\d+(?:[.,]\d+)?(?:\s*[×x]\s*\d+(?:[.,]\d+)?)*\s*(?:cm|mm|m)\s*$/i;

/**
 * Modèle d'une fiche : le titre sans son type en tête ni ses dimensions.
 * « Tapis de couloir Adonic Mist 80 × 250 cm » (type « Tapis de couloir ») → « Adonic Mist ».
 */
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
  /** Vide pour une finition valable sur toute la marque. */
  model: string;
  finish: string;
  /** Titre de groupe dans la liste : le modèle, ou le nom de l'option (« Piètement »). */
  group: string;
  kind: StockKind;
};

/** Valeurs d'une option combinée (« Plateau - Piètement ») rendues une à une. */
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
export const FABRICS: Record<string, string[]> = {
  vitra: [
    "Laser RE", "Cosy 2", "Iroko 2", "Fiord 2", "Volo", "Tonus", "Hola", "Cento", "Laser",
    "Hopsak", "Twill", "Plano", "Track", "Flocca", "Checker", "Dumet", "Credo", "Mello",
    "Dinamica", "Corsaro", "Nubia", "Rivo", "Aura", "Cura",
  ],
};

const wordIn = (hay: string, word: string) =>
  ` ${norm(hay).replace(/[^a-z0-9]+/g, " ")} `.includes(` ${norm(word).replace(/[^a-z0-9]+/g, " ")} `);

/** Tissu nommé dans le titre d'une fiche de la marque, ou "" . */
export function fabricOf(vendor: string, title: string) {
  const list = [...(FABRICS[norm(vendor)] ?? [])].sort((a, b) => b.length - a.length);
  return list.find((f) => wordIn(title, f)) ?? "";
}

/** Option qui porte la couleur du tissu : « Couleur », « Coloris », « Tissu »… */
const FABRIC_COLOUR = /^(couleur|coloris|tissu|couleur (du )?tissu|revetement)$/;

export const stockKey = (model: string, finish: string) => `${norm(model)}|${norm(finish)}`;

/**
 * Liste à cocher d'une marque, tirée de ses fiches : une ligne par modèle et
 * couleur pour les tapis et tissus, une ligne par finition pour le reste.
 */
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

/**
 * Échantillons qui valent pour une finition d'une fiche : même marque, même
 * modèle (ou finition de toute la marque), et la valeur figure dans les
 * options de la variante.
 */
export function stockFor<R extends StockRow>(
  rows: R[],
  product: { vendor: string; title: string; productType: string },
  variantOptions: { name: string; value: string }[],
): R[] {
  const vendor = norm(product.vendor);
  const model = norm(modelOf(product.title, product.productType));
  const values = new Set(
    variantOptions.flatMap((o) => o.value.split(/\s+-\s+/).concat(o.value)).map(norm),
  );
  return rows.filter(
    (r) =>
      norm(r.vendor) === vendor &&
      (!r.model ||
        norm(r.model) === model ||
        (r.kind === "carte" && fabricOf(product.vendor, product.title) !== "" && wordIn(product.title, r.model))) &&
      (values.has(norm(r.finish)) || (r.finish === "—" && norm(r.model) === model)),
  );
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
export function parseStockInput(form: Record<string, unknown>): StockInput | null {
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
export function parseChecked(raw: unknown): Proposal[] {
  let list: unknown;
  try {
    list = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Proposal[] = [];
  for (const x of list.slice(0, 3000)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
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
      // Même cellule que le bordereau : une valeur qui commence par = + - @
      // n'est pas lue comme une formule par Excel (audit du 12/12/2026).
      .map(csvCell)
      .join(";"),
  );
  return "﻿" + [head.join(";"), ...lines].join("\r\n") + "\r\n";
}
