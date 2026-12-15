import type { Vars } from "../i18n/core";
import { KeyedError } from "../lib/keyed-error";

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

/** Panne technique, par opposition à un refus rédigé pour l'utilisateur. */
export function isTechnicalError(e: unknown): boolean {
  if (!(e instanceof Error)) return true;
  if (e.name.startsWith("PrismaClient") || BUG_NAMES.has(e.name)) return true;
  const code = (e as { code?: unknown }).code;
  if (typeof code === "string" && /^(P\d{4}|E[A-Z]+)$/.test(code)) return true;
  return /prisma|invocation|database server|ECONN|ETIMEDOUT|\n\s+at /i.test(e.message);
}

/** Texte à montrer ; la panne technique est journalisée sans son contenu. */
export function publicMessage(e: unknown, where: string, fallback = TECHNICAL_MESSAGE) {
  if (!isTechnicalError(e)) return (e as Error).message;
  const err = e as { name?: unknown; code?: unknown } | null;
  console.error(`[${where}] ${String(err?.name ?? typeof e)}${err?.code ? ` ${String(err.code)}` : ""}`);
  return fallback;
}

/** Corps d'une réponse d'erreur : la clé à passer à t() et ses variables. */
export function publicError(
  e: unknown,
  where: string,
  fallback = TECHNICAL_MESSAGE,
): { error: string; vars?: Vars } {
  if (e instanceof KeyedError) return { error: e.key, vars: e.vars };
  return { error: publicMessage(e, where, fallback) };
}
