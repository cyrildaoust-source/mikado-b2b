import type { FormValue } from "./form-value";
import type { JsonInput } from "./json-tree";
import { expandLine, selectedLines, type Line, type QuoteState } from "./quote";
import { fold } from "./search-fold";

/**
 * Marques demandées (Cyril, 14/12/2026, d'après l'étude de marché
 * prescripteurs) : classer les marques d'après ce que les architectes font
 * vraiment, en comptant une marque une fois par projet et en distinguant
 * demandée, devisée et commandée.
 *
 * - demandée : « Une marque vous manque ? » (page Marques, catalogue) ;
 * - citée : « Marques prescrites » du questionnaire « Ma pratique » ;
 * - devisée : présente dans un devis, ligne du catalogue ou ligne libre ;
 * - commandée : retenue dans un devis accepté ou commandé.
 */

export const BRAND_REQUEST_MAX = 80;
export const BRAND_NOTE_MAX = 300;

/** Clé d'une marque : « &Tradition », « And Tradition » et « andtradition » se rejoignent. */
export function brandKey(name: string) {
  return fold(name.replace(/&/g, " and ")).replace(/\s+/g, "");
}

/** Marques d'un texte libre : « Hay, Muuto et Gubi / Flos ». */
export function splitBrands(text: string): string[] {
  return text
    .split(/[,;/\n•·]|\s+(?:et|and|en)\s+/i)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 2 && s.length <= BRAND_REQUEST_MAX);
}

/** Nom de marque saisi par l'architecte, nettoyé ; vide s'il ne vaut rien. */
export function cleanBrand(raw: FormValue | JsonInput) {
  const s = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BRAND_REQUEST_MAX);
  return brandKey(s) ? s : "";
}

type QuoteRow = { id: number; status: string; state: QuoteState | null };

/** Toutes les lignes d'un devis, alternatives et lots dépliés compris. */
function allLines(s: QuoteState): Line[] {
  return [
    ...s.groups.flatMap((g) => g.items.flatMap((i) => expandLine(i))),
    ...s.extras,
  ];
}

const ORDERED = new Set(["accepted", "converted"]);

export type BrandDemandRow = {
  brand: string;
  inCatalogue: boolean;
  /** Personnes qui l'ont demandée. */
  requested: number;
  /** Personnes qui la citent dans « Ma pratique ». */
  cited: number;
  /** Projets où elle est devisée ; dont hors catalogue (ligne libre). */
  quoted: number;
  quotedOff: number;
  /** Projets acceptés ou commandés où elle est retenue. */
  ordered: number;
  /** Dernières précisions laissées avec une demande. */
  notes: string[];
};

export function brandDemand(input: {
  catalogue: string[];
  requests: { userId: number; brand: string; note: string }[];
  practice: { userId: number; brands: string }[];
  quotes: QuoteRow[];
}): BrandDemandRow[] {
  const rows = new Map<
    string,
    {
      names: Map<string, number>;
      requested: Set<number>;
      cited: Set<number>;
      quoted: Set<number>;
      quotedOff: Set<number>;
      ordered: Set<number>;
      notes: string[];
    }
  >();
  const catalogue = new Map(input.catalogue.map((v) => [brandKey(v), v]));
  const row = (name: string) => {
    const k = brandKey(name);
    if (!k) return null;
    let r = rows.get(k);
    if (!r) {
      r = {
        names: new Map(),
        requested: new Set(),
        cited: new Set(),
        quoted: new Set(),
        quotedOff: new Set(),
        ordered: new Set(),
        notes: [],
      };
      rows.set(k, r);
    }
    r.names.set(name, (r.names.get(name) || 0) + 1);
    return r;
  };
  for (const q of input.requests) {
    const r = row(q.brand);
    if (!r) continue;
    r.requested.add(q.userId);
    if (q.note && r.notes.length < 3) r.notes.push(q.note);
  }
  for (const p of input.practice)
    for (const name of splitBrands(p.brands)) row(name)?.cited.add(p.userId);
  for (const q of input.quotes) {
    if (!q.state) continue;
    for (const l of allLines(q.state)) {
      const v = (l.vendor || "").trim();
      if (!v || l.deliveryFee) continue;
      const r = row(v);
      if (!r) continue;
      r.quoted.add(q.id);
      if (!l.variantId) r.quotedOff.add(q.id);
    }
    if (ORDERED.has(q.status))
      for (const l of selectedLines(q.state)) {
        const v = (l.vendor || "").trim();
        if (v && !l.deliveryFee) row(v)?.ordered.add(q.id);
      }
  }
  return [...rows]
    .map(([k, r]) => {
      const spelled = [...r.names].sort((a, b) => b[1] - a[1])[0][0];
      return {
        brand: catalogue.get(k) ?? spelled,
        inCatalogue: catalogue.has(k),
        requested: r.requested.size,
        cited: r.cited.size,
        quoted: r.quoted.size,
        quotedOff: r.quotedOff.size,
        ordered: r.ordered.size,
        notes: r.notes,
      };
    })
    .sort(
      (a, b) =>
        b.ordered - a.ordered ||
        b.quoted - a.quoted ||
        b.requested + b.cited - (a.requested + a.cited) ||
        a.brand.localeCompare(b.brand, "fr"),
    );
}

/** Marques qui manquent : demandées, citées ou devisées hors catalogue, absentes du catalogue. */
export const missingBrands = (rows: BrandDemandRow[]) =>
  rows
    .filter((r) => !r.inCatalogue)
    .sort(
      (a, b) =>
        b.quotedOff + b.requested + b.cited - (a.quotedOff + a.requested + a.cited) ||
        a.brand.localeCompare(b.brand, "fr"),
    );
