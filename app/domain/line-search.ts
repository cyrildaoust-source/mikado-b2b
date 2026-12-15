// Constat 58 : où une référence, une marque ou un modèle apparaît dans un devis.
import type { QuoteState } from "./quote";

export type LineHit = { piece: string; name: string; sku: string; versions: string[] };

const norm = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Lignes d'un état qui portent le terme dans la référence, la marque ou la désignation. */
export function lineHits(s: QuoteState, search: string, version: string): LineHit[] {
  const t = norm(search.trim());
  if (t.length < 2) return [];
  const match = (l: { sku?: string; name: string; vendor?: string }) =>
    [l.sku ?? "", l.name, l.vendor ?? ""].some((v) => norm(v).includes(t));
  const hits: LineHit[] = [];
  for (const g of s.groups)
    for (const i of g.items)
      for (const l of [i, ...(i.parts ?? [])])
        if (match(l)) hits.push({ piece: g.section || "Produits", name: l.name, sku: l.sku ?? "", versions: [version] });
  for (const e of s.extras)
    if (!e.deliveryFee && match(e))
      hits.push({ piece: s.groups.find((g) => g.id === e.parent)?.section ?? "Prestations", name: e.name, sku: e.sku ?? "", versions: [version] });
  return hits;
}

/** Fusionne les mêmes lignes vues dans plusieurs versions, dans l'ordre donné. */
export type MergedHits = { hits: LineHit[]; more: number };

export function mergeHits(lists: LineHit[][], max = 3): MergedHits {
  const byKey = new Map<string, LineHit>();
  for (const list of lists)
    for (const h of list) {
      const k = `${h.piece}\u0000${h.name}\u0000${h.sku}`;
      const seen = byKey.get(k);
      if (!seen) byKey.set(k, { ...h, versions: [...h.versions] });
      else for (const v of h.versions) if (!seen.versions.includes(v)) seen.versions.push(v);
    }
  const all = [...byKey.values()];
  return { hits: all.slice(0, max), more: Math.max(0, all.length - max) };
}
