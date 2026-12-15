// Constat 31 (audit du 15/12/2026) : le dossier complet d'un projet contient
// un tableur lisible, montants en euros, à la place des fichiers JSON en
// centimes. Même format que les bordereaux : UTF-8 avec BOM, « ; », CRLF.
import { csvCell, sheetRows } from "./site-sheet";
import { fiscalTotals, type QuoteState } from "./quote";

export type ExportRevision = {
  name: string;
  issuedAt: Date | null;
  state: QuoteState;
};

export type ExportDecision = {
  revision: string | null;
  status: string;
  direct: boolean;
  client: string;
  acceptedAt: Date;
  remark: string;
  net: number;
  tax: number;
  gross: number;
  architectName: string | null;
  architectSignedAt: Date | null;
  /** Ce que Mikado Deco facture au bureau, au prix pro. */
  billing: { net: number; tax?: number; gross?: number } | null;
  invoicedAt: Date | null;
  dueDate: Date | null;
};

const STATUS: ReadonlyMap<string, string> = new Map(Object.entries({
  accepted: "Accepté, contresignature attendue",
  signed: "Contresigné",
  invoiced: "Facturé",
  reopened: "Rouvert pour une nouvelle version",
  cancelled: "Annulé",
}));

const day = (d: Date | null | undefined) =>
  d ? d.toLocaleDateString("fr-BE", { timeZone: "Europe/Brussels" }) : "";
const euros = (c: number | null | undefined) =>
  c === null || c === undefined ? "" : (c / 100).toFixed(2).replace(".", ",");

const COLUMNS = [
  "Type",
  "Version",
  "Date",
  "Pièce ou personne",
  "Désignation",
  "Référence",
  "Quantité",
  "HTVA (€)",
  "TVA (€)",
  "TVAC (€)",
  "Remarque",
];

/** Le projet, chaque version (total et lignes retenues), chaque accord. */
export function projectCsv(
  project: { number: string; title: string; customer: string; status: string; createdAt: Date },
  revisions: ExportRevision[],
  decisions: ExportDecision[],
) {
  const rows: (string | number)[][] = [
    ["Projet", "", day(project.createdAt), project.customer, project.title, project.number, "", "", "", "", project.status],
  ];
  for (const r of revisions) {
    const f = fiscalTotals(r.state);
    rows.push(["Version", r.name, day(r.issuedAt), r.state.client, r.state.project, "", "", euros(f.net), euros(f.gross - f.net), euros(f.gross), ""]);
    for (const l of sheetRows(r.state, "interne", null))
      rows.push(["Ligne", r.name, "", l.piece, [l.produit, l.finition].filter(Boolean).join(" - "), l.reference, l.quantite, euros(l.prixClient), "", "", l.type]);
  }
  for (const d of decisions) {
    rows.push([
      d.direct ? "Commande directe" : "Accord du client",
      d.revision ?? "",
      day(d.acceptedAt),
      d.client,
      STATUS.get(d.status) ?? d.status,
      "",
      "",
      euros(d.net),
      euros(d.tax),
      euros(d.gross),
      d.remark,
    ]);
    if (d.architectSignedAt)
      rows.push(["Contresignature", d.revision ?? "", day(d.architectSignedAt), d.architectName ?? "", "", "", "", "", "", "", ""]);
    if (d.billing)
      rows.push([
        "Facture Mikado Deco",
        d.revision ?? "",
        day(d.invoicedAt),
        "",
        d.dueDate ? `Échéance le ${day(d.dueDate)}` : "",
        "",
        "",
        euros(d.billing.net),
        euros(d.billing.tax),
        euros(d.billing.gross),
        d.invoicedAt ? "" : "Pas encore facturé",
      ]);
  }
  return "﻿" + [COLUMNS, ...rows].map((l) => l.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
