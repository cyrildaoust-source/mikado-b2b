import { timingSafeEqual } from "node:crypto";

/** Secret des tâches planifiées : « Authorization: Bearer … », comparé en temps constant. */
function sameSecret(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function bearerOk(
  request: Request,
  secret: string | undefined,
  min = 32,
) {
  const s = secret || "";
  if (s.length < min) return false;
  return sameSecret(request.headers.get("authorization") || "", `Bearer ${s}`);
}

/** « Authorization: Bearer $CRON_SECRET » envoyé par Vercel. Sans secret, refus. */
export function cronAuthorized(request: Request) {
  return bearerOk(request, process.env.CRON_SECRET, 16);
}

/**
 * Accès à /internal/bibliotheque : le jeton INTERNAL_TOKEN (32 caractères ou
 * plus) dans « Authorization: Bearer … », ou une session admin ouverte dans
 * l'outil lui-même. Sinon 404, comme si la route n'existait pas.
 */
export async function requireInternal(request: Request) {
  if (bearerOk(request, process.env.INTERNAL_TOKEN)) return;
  // Le cookie (SameSite=Lax) suit aussi un lien cliqué ailleurs, qui lancerait
  // un import à l'insu de Mikado Deco (audit du 12/12/2026). Un navigateur
  // ancien sans Sec-Fetch-Site reste admis.
  const site = request.headers.get("sec-fetch-site");
  if (!site || site === "same-origin" || site === "none") {
    const { currentUser } = await import("./auth.server");
    const user = await currentUser(request);
    if (user?.role === "admin") return;
  }
  throw new Response("Introuvable", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}
