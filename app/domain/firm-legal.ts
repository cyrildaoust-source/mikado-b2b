/**
 * Mentions légales du cabinet sur ses propositions (Cyril, 02/12/2026).
 *
 * Toute entreprise belge indique sur ses documents (offres, bons de commande,
 * factures, lettres) son numéro d'entreprise, sa domiciliation et au moins un
 * compte de paiement (Code de droit économique, art. III.25 et III.26). Une
 * société y ajoute sa dénomination, sa forme juridique, « RPM » et le tribunal
 * de l'entreprise de son siège (Code des sociétés et des associations,
 * art. 2:20). La mention TVA suit le régime :
 * - assujetti : « TVA BE 0123.456.789 » ;
 * - franchise des petites entreprises : « TVA 0123.456.789 » ;
 * - non assujetti : le numéro d'entreprise seul.
 */

export const LEGAL_FORMS: [code: string, label: string][] = [
  ["SRL", "SRL, société à responsabilité limitée"],
  ["SA", "SA, société anonyme"],
  ["SC", "SC, société coopérative"],
  ["SNC", "SNC, société en nom collectif"],
  ["SComm", "SComm, société en commandite"],
  ["SS", "Société simple"],
  ["ASBL", "ASBL"],
];

export const VAT_REGIMES: [code: string, label: string][] = [
  ["liable", "Assujetti à la TVA"],
  ["franchise", "Franchise des petites entreprises"],
  ["exempt", "Non assujetti"],
];

export type VatRegime = "liable" | "franchise" | "exempt";

/** « BE0403170701 » → « 0403.170.701 ». */
export function enterpriseNumber(vat: string) {
  const d = vat.replace(/^BE/, "");
  return /^\d{10}$/.test(d) ? `${d.slice(0, 4)}.${d.slice(4, 7)}.${d.slice(7)}` : vat;
}

/** Mention TVA ou numéro d'entreprise, selon le régime. */
export function vatMention(vat: string, regime: string) {
  if (!vat) return "";
  const belgian = /^BE\d{10}$/.test(vat);
  if (!belgian) return `TVA ${vat}`;
  const n = enterpriseNumber(vat);
  if (regime === "franchise") return `TVA ${n}`;
  if (regime === "exempt") return `N° d'entreprise ${n}`;
  return `TVA BE ${n}`;
}

/** IBAN : forme et clé modulo 97 (ISO 13616). */
export function ibanProblem(iban: string): string | null {
  if (!iban) return null;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban))
    return "IBAN : deux lettres de pays, deux chiffres, puis le numéro de compte.";
  if (iban.startsWith("BE") && iban.length !== 16)
    return "Un IBAN belge a 16 caractères : BE suivi de 14 chiffres.";
  const moved = iban.slice(4) + iban.slice(0, 4);
  const digits = moved.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const ch of digits) rest = (rest * 10 + Number(ch)) % 97;
  return rest === 1 ? null : "Cet IBAN n'existe pas : vérifiez les chiffres.";
}

export const normalizeIban = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** « BE68539007547034 » → « BE68 5390 0754 7034 ». */
export const formatIban = (iban: string) => iban.replace(/(.{4})(?=.)/g, "$1 ");

export type LegalInput = {
  kind: string;
  name: string;
  tradeName: string;
  legalForm: string;
  vat: string;
  vatRegime: string;
  rpm: string;
  iban: string;
  bic: string;
  orderNumber: string;
};

/** Nom imprimé : la dénomination suivie de la forme juridique. */
export function displayName(f: Pick<LegalInput, "kind" | "name" | "tradeName" | "legalForm">) {
  const name = f.name.trim();
  if (f.kind === "individual")
    return f.tradeName.trim() ? `${f.tradeName.trim()} · ${name}` : name;
  if (!f.legalForm || !name) return name;
  return new RegExp(`\\b${f.legalForm}$`, "i").test(name) ? name : `${name} ${f.legalForm}`;
}

/** Lignes de mentions légales, sous l'adresse et le contact. */
export function legalLines(f: LegalInput): string[] {
  const company = f.kind !== "individual";
  const first = [
    vatMention(f.vat, f.vatRegime),
    company && f.rpm.trim() ? `RPM ${f.rpm.trim()}` : "",
  ].filter(Boolean);
  const bank = f.iban
    ? `IBAN ${formatIban(f.iban)}${f.bic.trim() ? ` · BIC ${f.bic.trim()}` : ""}`
    : "";
  const order = f.orderNumber.trim()
    ? `Ordre des architectes n° ${f.orderNumber.trim()}`
    : "";
  return [first.join(" · "), bank, order].filter(Boolean);
}
