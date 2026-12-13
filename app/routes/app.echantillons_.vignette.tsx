import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { stockThumbs } from "../services/sample-stock.server";
import { norm } from "../domain/sample-stock";
import { sized } from "../components/catalog/image";

// Vignette d'un échantillon de tissu ou de tapis (13/12/2026) : renvoie vers
// la photo Shopify de la couleur, lue sur les fiches du modèle. Chargée par la
// liste des échantillons au magasin, image par image, à l'affichage.

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) return new Response(null, { status: 403 });
  const url = new URL(request.url);
  const vendor = (url.searchParams.get("marque") || "").slice(0, 150);
  const model = (url.searchParams.get("modele") || "").slice(0, 150);
  const finish = (url.searchParams.get("finition") || "").slice(0, 200);
  if (!vendor || !model || !finish) return new Response(null, { status: 404 });
  const thumbs = await stockThumbs(c.admin, vendor, model).catch(() => null);
  const img = thumbs?.get(norm(finish));
  if (!img)
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": thumbs ? "private, max-age=3600" : "no-store" },
    });
  return new Response(null, {
    status: 302,
    headers: { Location: sized(img, 160), "Cache-Control": "private, max-age=86400" },
  });
}
