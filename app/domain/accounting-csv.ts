import Papa from "papaparse";
export type AccountingRow = {
  number: string;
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

export function parseEuros(raw: string): number | null {
  let v = raw.replace(/[€\s  ]/g, "");
  if (!v) return null;
  const paren = /^\((.*)\)$/.exec(v);
  if (paren) v = `-${paren[1]}`;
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

export function parseAccountingCsv(text: string): AccountingRow[] {
  const { data: rows, errors } = Papa.parse<string[]>(text, {
    skipEmptyLines: "greedy",
    delimitersToGuess: [";", ",", "\t"],
  });
  if (errors.some((e) => e.type === "Quotes")) throw Error("Guillemets non fermés dans le fichier CSV.");
  if (!rows.length) throw Error("Le fichier est vide.");
  if (rows.some((row) => row.length !== rows[0].length))
    throw Error("Une ligne du fichier CSV ne contient pas le bon nombre de colonnes.");
  const head = rows[0].map(norm);
  const find = (names: string[]) => head.findIndex((h) => names.includes(h));
  const iNumber = find(NUMBER),
    iNet = find(NET),
    iState = find(STATE),
    iPay = find(PAYMENT);
  if (iNumber < 0)
    throw Error(
      "Colonne du numéro de facture introuvable (« Numéro », « Number » ou « Référence »).",
    );
  return rows.slice(1).flatMap((c) => {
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
  net: number;
  paid: boolean;
};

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
