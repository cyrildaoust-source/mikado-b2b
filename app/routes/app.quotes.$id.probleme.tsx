import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { context, isExternal, ownerScope } from "../services/context.server";
import { presentation } from "../services/pro-price.server";
import { assertQuoteAccess } from "../services/quotes.server";
import {
  IssueRefused,
  issuePhoto,
  reportIssue,
  updateIssue,
} from "../services/delivery-issues.server";
import { readIssue, readIssueUpdate } from "../domain/delivery-issue";
import { publicError } from "../services/errors.server";

// Problème à la livraison (14/12/2026) : l'architecte signale depuis le devis,
// Mikado Deco répond. Route de ressource : photo en GET, actions en POST.

/** Photo réduite dans le navigateur ; la requête reste sous la limite de Vercel. */
const MAX_REQUEST = 4_400_000;

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  // Constat 13 : route de ressource, le garde de routes/app ne la couvre pas.
  if (presentation(request)) throw new Response("Introuvable", { status: 404 });
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const issueId = Number(new URL(request.url).searchParams.get("photo"));
  const photo = Number.isSafeInteger(issueId) ? await issuePhoto(id, issueId) : null;
  if (!photo) throw new Response("Photo introuvable", { status: 404 });
  return new Response(new Uint8Array(photo.data), {
    headers: {
      "Content-Type": photo.mime,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  if (presentation(request)) return { error: "Fermé en mode présentation." };
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  if (Number(request.headers.get("content-length")) > MAX_REQUEST)
    return { error: "La photo est trop lourde. Essayez une autre photo." };
  const form = await request.formData();
  try {
    if (form.get("intent") === "update") {
      // Le suivi est posé par Mikado Deco seul.
      if (isExternal(c)) throw new Response("Réservé à Mikado Deco", { status: 403 });
      const read = readIssueUpdate(form);
      if ("error" in read) return { error: read.error };
      await updateIssue(c.shop, id, Number(form.get("issue")), read, c.actor);
      return { ok: "Suivi enregistré." };
    }
    const read = readIssue(form);
    if ("error" in read) return { error: read.error };
    await reportIssue(c.shop, id, c.user?.id ?? null, read, form.get("photo"), c.actor);
    return { ok: "Signalement envoyé à Mikado Pro.", reported: true };
  } catch (e) {
    if (e instanceof IssueRefused) return publicError(e, "signalement");
    throw e;
  }
}
