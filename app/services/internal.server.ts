import { timingSafeEqual } from "node:crypto";
import { UserRefusal } from "../domain/refusal";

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

/** Paramètre refusé par une route interne : 400 et le texte tel quel. */
export class InternalRefusal extends UserRefusal {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/**
 * Route /internal/* de remplissage : la porte (requireInternal), la réponse
 * JSON jamais mise en cache, le refus d'un paramètre (InternalRefusal) et la
 * panne d'un import (502). Une panne technique ne montre pas son texte
 * (publicMessage), un refus rédigé par le service passe tel quel.
 */
export async function internalRoute(
  request: Request,
  run: (url: URL) => Promise<unknown>,
  failure = "Import impossible.",
) {
  await requireInternal(request);
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(await run(new URL(request.url)), { headers });
  } catch (e) {
    if (e instanceof InternalRefusal)
      return Response.json({ error: e.message }, { status: e.status, headers });
    const { publicMessage } = await import("./errors.server");
    return Response.json(
      { error: publicMessage(e, "internal", failure) },
      { status: 502, headers },
    );
  }
}
