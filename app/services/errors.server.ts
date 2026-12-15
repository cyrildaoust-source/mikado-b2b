import { errorFields } from "../domain/fields";
import type { Vars } from "../i18n/core";
import { KeyedError } from "../lib/keyed-error";
import { UserRefusal } from "../domain/refusal";

/**
 * Message d'erreur montré à l'écran (audit du 12/12/2026). Les refus voulus
 * du code (« Ce lien a expiré », « Vérifiez le formulaire ») passent tels
 * quels. Une panne technique (base de données, bug JavaScript, JSON illisible)
 * ne montre jamais son texte : il peut contenir l'adresse de la base, un
 * chemin du serveur ou un extrait de requête. Elle est journalisée par son
 * nom et son code seulement, et l'utilisateur lit un message neutre.
 */
export const TECHNICAL_MESSAGE =
  "Un incident technique empêche l'opération. Réessayez dans un instant.";

const BUG_NAMES = new Set([
  "TypeError",
  "SyntaxError",
  "RangeError",
  "ReferenceError",
  "EvalError",
  "URIError",
  "AbortError",
  "TimeoutError",
]);

const PRISMA_UNIQUE_VIOLATION = "P2002";

export function isUniqueViolation(cause: unknown): boolean {
  return errorFields(cause).code === PRISMA_UNIQUE_VIOLATION;
}

/** Panne technique, par opposition à un refus rédigé pour l'utilisateur. */
export function isTechnicalError(cause: unknown): boolean {
  if (cause instanceof UserRefusal) return false;
  if (!(cause instanceof Error)) return true;
  if (cause.name.startsWith("PrismaClient") || BUG_NAMES.has(cause.name)) return true;
  if (/^(P\d{4}|E[A-Z]+)$/.test(errorFields(cause).code)) return true;
  return /prisma|invocation|database server|ECONN|ETIMEDOUT|\n\s+at /i.test(cause.message);
}

/** Texte à montrer ; la panne technique est journalisée sans son contenu. */
export function publicMessage(cause: unknown, where: string, fallback = TECHNICAL_MESSAGE) {
  if (cause instanceof Error && !isTechnicalError(cause)) return cause.message;
  const { name, code } = errorFields(cause);
  console.error(`[${where}] ${name || "valeur levée hors Error"}${code ? ` ${code}` : ""}`);
  return fallback;
}

export type PublicError = { error: string; vars?: Vars };

/** Corps d'une réponse d'erreur : la clé à passer à t() et ses variables. */
export function publicError(cause: unknown, where: string, fallback = TECHNICAL_MESSAGE): PublicError {
  if (cause instanceof KeyedError) return { error: cause.key, vars: cause.vars };
  return { error: publicMessage(cause, where, fallback) };
}
