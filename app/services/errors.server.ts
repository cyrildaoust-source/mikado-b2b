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

export function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: unknown } | null)?.code === PRISMA_UNIQUE_VIOLATION;
}

export function isTechnicalError(e: unknown): boolean {
  if (!(e instanceof Error)) return true;
  if (e.name.startsWith("PrismaClient") || BUG_NAMES.has(e.name)) return true;
  const code = (e as { code?: unknown }).code;
  if (typeof code === "string" && /^(P\d{4}|E[A-Z]+)$/.test(code)) return true;
  return /prisma|invocation|database server|ECONN|ETIMEDOUT|\n\s+at /i.test(e.message);
}

export function publicMessage(e: unknown, where: string, fallback = TECHNICAL_MESSAGE) {
  if (!isTechnicalError(e)) return (e as Error).message;
  const err = e as { name?: unknown; code?: unknown } | null;
  console.error(`[${where}] ${String(err?.name ?? typeof e)}${err?.code ? ` ${String(err.code)}` : ""}`);
  return fallback;
}
