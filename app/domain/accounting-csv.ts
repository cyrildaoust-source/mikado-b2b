// Constat 84 : rapprochement des factures notées dans Mikado Pro avec un
// export de la comptabilité (CSV d'Odoo ou d'un autre logiciel). Lecture et
// comparaison pures : rien n'est modifié d'après l'export, les écarts sont
// seulement signalés.

export type AccountingRow = {
  number: string;
  /** Montant HTVA en centimes, null s'il manque. */
  net: number | null;
  cancelled: boolean;
  paid: boolean;
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

const NUMBER = [
  "number",
  "numero",
  "name",
  "reference",
  "facture",
  "invoice",
  "piece",
];
const NET = [
  "untaxedamount",
  "montanthtva",
  "montanthorstaxe",
  "montanthorstaxes",
  "htva",
  "totalht",
  "untaxed",
  "montantht",
];
const STATE = ["status", "state", "statut", "etat"];
const PAYMENT = [
  "paymentstatus",
  "paymentstate",
  "statutdepaiement",
  "etatdupaiement",
  "paiement",
];

function splitLine(line: string, sep: string) {
  const out: string[] = [];
  let cur = "",
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      out.push(cur);
      cur = "";
    }
    else cur += c;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

/** Montant lu en euros (« 1 234,56 », « 1234.56 », « 1.234,56 € ») vers centimes. */
export function parseEuros(raw: string): number | null {
  let v = raw.replace(/[€\s  ]/g, "");
  if (!v) return null;
  // Négatif comptable : « (12,50) ».
  const paren = /^\((.*)\)$/.exec(v);
  if (paren) v = `-${paren[1]}`;
  // Points de milliers seuls, à la belge : « 1.234 » ou « 12.345.678 ».
  if (/^-?\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, "");
  else if (v.includes(",") && v.includes("."))
    v =
      v.lastIndexOf(",") > v.lastIndexOf(".")
        ? v.replace(/\./g, "").replace(",", ".")
        : v.replace(/,/g, "");
  else v = v.replace(",", ".");
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Lit l'export : en-tête obligatoire avec au moins la colonne du numéro. */
export function parseAccountingCsv(text: string): AccountingRow[] {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (!lines.length) throw Error("Le fichier est vide.");
  const sep = [";", ",", "\t"].sort(
    (a, b) => lines[0].split(b).length - lines[0].split(a).length,
  )[0];
  const head = splitLine(lines[0], sep).map(norm);
  const find = (names: string[]) => head.findIndex((h) => names.includes(h));
  const iNumber = find(NUMBER),
    iNet = find(NET),
    iState = find(STATE),
    iPay = find(PAYMENT);
  if (iNumber < 0)
    throw Error(
      "Colonne du numéro de facture introuvable (« Numéro », « Number » ou « Référence »).",
    );
  return lines.slice(1).flatMap((l) => {
    const c = splitLine(l, sep);
    const number = (c[iNumber] ?? "").trim();
    if (!number) return [];
    const state = norm(c[iState] ?? "");
    const pay = norm(c[iPay] ?? "");
    return [
      {
        number,
        net: iNet >= 0 ? parseEuros(c[iNet] ?? "") : null,
        cancelled: [
          "cancel",
          "cancelled",
          "annule",
          "annulee",
          "canceled",
        ].includes(state),
        paid: ["paid", "paye", "payee", "inpayment", "enpaiement"].includes(
          pay,
        ),
      },
    ];
  });
}

export type ProInvoice = {
  id: number;
  invoiceNumber: string | null;
  /** Montant HTVA de la facture émise : facturé moins le crédit de parrainage. */
  net: number;
  paid: boolean;
};

/** Écart de chaque facture de Mikado Pro par rapport à l'export, vide si tout concorde. */
export function reconcile(pro: ProInvoice[], rows: AccountingRow[]) {
  const byNumber = new Map(rows.map((r) => [r.number.toLowerCase(), r]));
  return pro.map((p) => {
    if (!p.invoiceNumber)
      return { id: p.id, issue: "Numéro comptable manquant dans Mikado Pro" };
    const r = byNumber.get(p.invoiceNumber.toLowerCase());
    if (!r) return { id: p.id, issue: "Absente de l'export comptable" };
    if (r.cancelled) return { id: p.id, issue: "Annulée en comptabilité" };
    if (r.net !== null && Math.abs(r.net - p.net) > 1)
      return {
        id: p.id,
        issue: `Montant HTVA différent en comptabilité (${(r.net / 100).toFixed(2).replace(".", ",")} €)`,
      };
    if (r.paid && !p.paid)
      return {
        id: p.id,
        issue: "Payée en comptabilité, pas encore notée dans Mikado Pro",
      };
    if (!r.paid && p.paid)
      return {
        id: p.id,
        issue: "Notée payée dans Mikado Pro, pas en comptabilité",
      };
    return { id: p.id, issue: "" };
  });
}
