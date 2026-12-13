/**
 * Messages des formulaires (Cyril, 13/12/2026) : ce que la personne peut
 * faire, avec un exemple. Les mêmes mots dans le navigateur et sur le
 * serveur, pour qu'une erreur ne change pas de forme selon qui la voit.
 */
export const EMAIL_MESSAGE =
  "Saisissez une adresse e-mail complète, comme nom@cabinet.be.";
export const EMAIL_EXAMPLE = "Exemple : nom@cabinet.be";
/** Une adresse avec un point après l'arobase (type="email" accepte « nom@cabinet »). */
export const EMAIL_PATTERN = "[^@\\s]+@[^@\\s]+\\.[^@\\s]+";

export const PHONE_MESSAGE =
  "Saisissez un numéro de téléphone d'au moins 8 chiffres, comme 0470 12 34 56.";
export const PHONE_EXAMPLE = "Exemple : 0470 12 34 56 ou +32 2 345 67 89";

export const VAT_MESSAGE =
  "Saisissez le numéro de TVA : BE suivi de 10 chiffres, comme BE0123456749.";
export const VAT_EXAMPLE = "Exemple : BE0123456749";

export const ZIP_MESSAGE = "Saisissez le code postal, comme 1180.";
