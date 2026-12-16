import { stringify } from "csv-stringify/sync";
import type { SheetMode, SheetRow } from "./site-sheet";
import { KIND_LABELS, type Proposal } from "./sample-stock";

type Cell = string | number | null | undefined;
const options = {
  delimiter: ";",
  record_delimiter: "\r\n",
  quoted_match: /^\s|\s$|[\r\n]/,
  // Conserver les montants négatifs et neutraliser les formules Excel.
  cast: {
    string: (s: string) =>
      /^[=+\-@\t\r]/.test(s) && !/^-\d+(,\d+)?$/.test(s) ? "'" + s : s,
  },
};

export function csvRows(rows: Cell[][]) {
  return stringify(rows, { ...options, bom: true });
}

export function csvCell(cell: Cell) {
  return stringify([[cell]], { ...options, eof: false });
}

const euros = (c: number | null | undefined) =>
  c === null || c === undefined ? "" : (c / 100).toFixed(2).replace(".", ",");

export function sheetCsv(
  rows: SheetRow[],
  mode: SheetMode,
  head: { numero: string; projet: string; statut: string },
) {
  const cols = [
    "Pièce",
    "Type",
    "Produit",
    "Finition",
    "Marque",
    "Référence",
    "Quantité",
    "Dimensions",
  ];
  if (mode === "interne")
    cols.push("Prix client HTVA (€)", "Coût pro HTVA (€)", "Marge (€)");
  const lines = [
    [
      `Bordereau ${mode === "chantier" ? "chantier, sans prix" : "interne, confidentiel"}`,
      head.numero,
      head.projet,
      head.statut,
    ],
    [],
    cols,
    ...rows.map((r) => {
      const base: (string | number)[] = [
        r.piece,
        r.type,
        r.produit,
        r.finition,
        r.marque,
        r.reference,
        r.quantite,
        r.dimensions,
      ];
      if (mode === "interne")
        base.push(
          euros(r.prixClient),
          euros(r.coutPro),
          r.prixClient !== undefined &&
            r.coutPro !== undefined &&
            r.coutPro !== null
            ? euros(r.prixClient - r.coutPro)
            : "",
        );
      return base;
    }),
  ];
  return csvRows(lines);
}

/** Fichier CSV (séparateur « ; », pour Excel en français) de la liste à remplir. */
export function stockCsv(
  vendor: string,
  rows: (Proposal & { held: boolean; reference?: string; note?: string })[],
) {
  const head = [
    "Marque",
    "Collection / groupe",
    "Modèle",
    "Coloris / finition",
    "Type d'échantillon",
    "En main (oui/non)",
    "Référence",
    "Note",
  ];
  return csvRows([
    head,
    ...rows.map((r) => [
      vendor,
      r.group,
      r.model,
      r.finish,
      KIND_LABELS[r.kind],
      r.held ? "oui" : "",
      r.reference ?? "",
      r.note ?? "",
    ]),
  ]);
}
