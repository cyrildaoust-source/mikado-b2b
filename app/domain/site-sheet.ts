// Constat 50 : bordereau des choix retenus, pour le chantier (sans prix) ou
// pour le bureau (prix client, coût pro et marge). CSV lisible par Excel :
// UTF-8 avec BOM, « ; », fins de ligne CRLF, formules neutralisées.
import { proPrice, publicUnitPrice, isCataloguePrice } from "./pro";
import { expandLine, lineTotal, quoteSections, type QuoteState } from "./quote";

export type SheetMode = "chantier" | "interne";

export type SheetRow = {
  piece: string;
  type: "Produit" | "Élément de lot" | "Option" | "Prestation";
  produit: string;
  finition: string;
  marque: string;
  reference: string;
  quantite: number;
  dimensions: string;
  /** Centimes HTVA, version interne seulement. */
  prixClient?: number;
  coutPro?: number | null;
};

/** « Chaise - Chêne - Noir » : produit « Chaise », finition « Chêne - Noir ». */
export function splitFinish(name: string) {
  const i = name.indexOf(" - ");
  return i < 0 ? { produit: name, finition: "" } : { produit: name.slice(0, i), finition: name.slice(i + 3) };
}

/** Dimensions écrites dans la désignation ou le détail (« 200 x 90 x 75 cm », « Ø 45 cm »). */
export function findDimensions(...texts: string[]) {
  const re = /(?:[LlPpHhØø]\s*)?\d+(?:[.,]\d+)?\s*(?:[x×]\s*(?:[LlPpHh]\s*)?\d+(?:[.,]\d+)?\s*){1,2}(?:cm|mm|m)\b|[Øø]\s*\d+(?:[.,]\d+)?\s*(?:cm|mm)\b/;
  for (const t of texts) {
    const m = t.replace(/<[^>]+>/g, " ").match(re);
    if (m) return m[0].replace(/\s+/g, " ").trim();
  }
  return "";
}

type AnyLine = QuoteState["groups"][number]["items"][number];

function row(
  piece: string,
  type: SheetRow["type"],
  l: AnyLine | Omit<AnyLine, "parts">,
  mode: SheetMode,
  discount: number | null,
): SheetRow {
  const r: SheetRow = {
    piece,
    type,
    ...splitFinish(l.name),
    marque: l.vendor ?? "",
    reference: l.sku ?? "",
    quantite: l.qty,
    dimensions: findDimensions(l.name, l.detail ?? ""),
  };
  if (mode === "interne") {
    r.prixClient = lineTotal(l);
    r.coutPro =
      discount !== null && type !== "Prestation" && isCataloguePrice(l)
        ? proPrice(publicUnitPrice(l) * l.qty, discount)
        : null;
  }
  return r;
}

/** Lignes retenues : produit choisi par groupe (lots dépliés), options et prestations cochées. */
export function sheetRows(s: QuoteState, mode: SheetMode, discount: number | null): SheetRow[] {
  const rows: SheetRow[] = [];
  for (const section of quoteSections(s)) {
    for (const g of section.groups) {
      const l = g.items.find((i) => i.id === g.selected);
      if (!l) continue;
      if (l.parts?.length) {
        // Le lot porte le prix ; ses éléments disent quoi poser.
        const parts = expandLine(l).map((p) => row(section.title, "Élément de lot", p, mode, discount));
        const lot: SheetRow = { ...row(section.title, "Produit", l, mode, discount), reference: "", dimensions: "" };
        if (mode === "interne") {
          const costs = parts.map((p) => p.coutPro);
          lot.coutPro = costs.every((c) => typeof c === "number")
            ? /* SAFETY: every vient de vérifier que chaque coût est un nombre. */ (costs as number[]).reduce((a, b) => a + b, 0)
            : null;
          for (const p of parts) p.prixClient = p.coutPro = undefined;
        }
        rows.push(lot, ...parts);
      } else rows.push(row(section.title, "Produit", l, mode, discount));
      for (const e of s.extras.filter((x) => x.selected && x.parent === g.id && !x.deliveryFee))
        rows.push(row(section.title, "Option", e, mode, discount));
    }
  }
  for (const e of s.extras.filter((x) => x.selected && !x.deliveryFee && !s.groups.some((g) => g.id === x.parent)))
    rows.push(row("Prestations", "Prestation", e, mode, discount));
  return rows;
}

/** Une cellule qui commence par = + - @ ou une tabulation n'est jamais lue
 *  comme une formule ; un nombre négatif seul (une marge) reste un nombre. */
export function csvCell(v: string | number | null | undefined) {
  let t = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t) && !/^-\d+(,\d+)?$/.test(t)) t = `'${t}`;
  return /[";\r\n]/.test(t) || t !== t.trim() ? `"${t.replace(/"/g, '""')}"` : t;
}

const euros = (c: number | null | undefined) =>
  c === null || c === undefined ? "" : (c / 100).toFixed(2).replace(".", ",");

export function sheetCsv(
  rows: SheetRow[],
  mode: SheetMode,
  head: { numero: string; projet: string; statut: string },
) {
  const cols = ["Pièce", "Type", "Produit", "Finition", "Marque", "Référence", "Quantité", "Dimensions"];
  if (mode === "interne") cols.push("Prix client HTVA (€)", "Coût pro HTVA (€)", "Marge (€)");
  const lines = [
    [`Bordereau ${mode === "chantier" ? "chantier, sans prix" : "interne, confidentiel"}`, head.numero, head.projet, head.statut],
    [],
    cols,
    ...rows.map((r) => {
      const base: (string | number)[] = [r.piece, r.type, r.produit, r.finition, r.marque, r.reference, r.quantite, r.dimensions];
      if (mode === "interne")
        base.push(
          euros(r.prixClient),
          euros(r.coutPro),
          r.prixClient !== undefined && typeof r.coutPro === "number" ? euros(r.prixClient - r.coutPro) : "",
        );
      return base;
    }),
  ];
  return "﻿" + lines.map((l) => l.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
