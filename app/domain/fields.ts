/**
 * Champs texte d'une erreur levée (Prisma, Node, fetch), relus par zod sans
 * `as` : un champ absent ou qui n'est pas un texte vaut "".
 */
import { z } from "zod";

const text = z.string().catch("");
const noFields = { name: "", code: "", errorCode: "", message: "" };
const errorSchema = z
  .object({ name: text, code: text, errorCode: text, message: text })
  .catch(noFields);

export type ErrorFields = z.infer<typeof errorSchema>;

/** Nom, code et message de l'erreur `cause`, "" pour ceux qui manquent. */
export function errorFields(cause: unknown): ErrorFields {
  return errorSchema.parse(cause);
}
