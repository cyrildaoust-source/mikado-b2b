/**
 * Mentions légales du bureau sur ses propositions (Cyril, 02/12 et 04/12/2026).
 *
 * Toute entreprise belge indique sur ses documents son numéro d'entreprise et
 * sa domiciliation (Code de droit économique, art. III.25). Une société y
 * ajoute sa forme juridique, « RPM » et le tribunal de l'entreprise de son
 * siège (Code des sociétés et des associations, art. 2:20). L'IBAN, le BIC et
 * le numéro de l'Ordre des architectes sont facultatifs : imprimés s'ils sont
 * remplis (Cyril, 02/12/2026).
 */

/** Personne physique : un indépendant, sans forme juridique ni RPM. */
export const INDIVIDUAL = "PP";

export const LEGAL_FORMS: [code: string, label: string][] = [
  [INDIVIDUAL, "Indépendant, personne physique"],
  ["SRL", "SRL, société à responsabilité limitée"],
  ["SA", "SA, société anonyme"],
  ["SC", "SC, société coopérative"],
  ["SNC", "SNC, société en nom collectif"],
  ["SComm", "SComm, société en commandite"],
  ["SS", "Société simple"],
];

export const isCompany = (legalForm: string) =>
  Boolean(legalForm) && legalForm !== INDIVIDUAL;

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

export const normalizeIban = (raw: string) =>
  raw.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** « BE68539007547034 » → « BE68 5390 0754 7034 ». */
export const formatIban = (iban: string) => iban.replace(/(.{4})(?=.)/g, "$1 ");

/** BIC : 8 ou 11 caractères. */
export const bicValid = (bic: string) =>
  !bic || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic);

export type LegalInput = {
  name: string;
  legalForm: string;
  rpm: string;
  iban: string;
  bic: string;
  orderNumber: string;
};

/**
 * Nom imprimé : la dénomination suivie de la forme juridique (« Atelier A SRL »).
 * Un indépendant sans nom commercial signe de son nom, prénom et nom (Cyril,
 * 05/12/2026).
 */
export function displayName(
  f: Pick<LegalInput, "name" | "legalForm">,
  person = "",
) {
  const name = f.name.trim();
  if (f.legalForm === INDIVIDUAL) return name || person.trim();
  if (!isCompany(f.legalForm) || !name) return name;
  return new RegExp(`\\b${f.legalForm}$`, "i").test(name)
    ? name
    : `${name} ${f.legalForm}`;
}

/**
 * Mentions sous le numéro d'entreprise : RPM, compte, Ordre. Un indépendant qui
 * signe d'un nom commercial y ajoute son propre nom.
 */
export function legalLines(f: LegalInput, person = ""): string[] {
  const who = person.trim();
  const own =
    f.legalForm === INDIVIDUAL &&
    who &&
    f.name.trim() &&
    f.name.trim().toLowerCase() !== who.toLowerCase()
      ? `Titulaire : ${who}`
      : "";
  const rpm = isCompany(f.legalForm) && f.rpm.trim() ? `RPM ${f.rpm.trim()}` : "";
  const bank = f.iban
    ? `IBAN ${formatIban(f.iban)}${f.bic ? ` · BIC ${f.bic}` : ""}`
    : "";
  const order = f.orderNumber.trim()
    ? `Ordre des architectes n° ${f.orderNumber.trim()}`
    : "";
  return [own, rpm, bank, order].filter(Boolean);
}
