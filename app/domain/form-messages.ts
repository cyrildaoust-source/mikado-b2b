/**
 * Messages des formulaires (Cyril, 13/12/2026) : ce que la personne peut
 * faire, avec un exemple. Les mêmes mots dans le navigateur et sur le
 * serveur, pour qu'une erreur ne change pas de forme selon qui la voit.
 */
export const EMAIL_MESSAGE =
  "Adresse e-mail incomplète, ex. nom@cabinet.be.";
export const EMAIL_EXAMPLE = "Exemple : nom@cabinet.be";
/** Une adresse avec un point après l'arobase (type="email" accepte « nom@cabinet »). */
export const EMAIL_PATTERN = "[^@\\s]+@[^@\\s]+\\.[^@\\s]+";

export const PHONE_MESSAGE =
  "Numéro incomplet, ex. 0470 12 34 56.";

/**
 * Numéro joignable (test complet du 14/12/2026) : chiffres, espaces, points,
 * tirets et parenthèses, un « + » ou « 00 » devant l'indicatif. En Belgique
 * sans indicatif : 0 puis 8 ou 9 chiffres ; avec un indicatif : 8 à 15
 * chiffres en tout.
 */
export function phoneValid(value: string) {
  const v = value.trim();
  if (!/^\+?[\d\s.\-/()]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "");
  if (v.startsWith("+") || digits.startsWith("00")) {
    const n = digits.startsWith("00") ? digits.slice(2) : digits;
    if (n.startsWith("32")) return n.length === 10 || n.length === 11;
    return n.length >= 8 && n.length <= 15;
  }
  if (digits.startsWith("0")) return digits.length === 9 || digits.length === 10;
  return false;
}
export const PHONE_EXAMPLE = "Ex. 0470 12 34 56";

export const VAT_MESSAGE =
  "TVA : BE et 10 chiffres, ex. BE0123456749.";
export const VAT_EXAMPLE = "Exemple : BE0123456749";

export const ZIP_MESSAGE = "Code postal, ex. 1180.";
