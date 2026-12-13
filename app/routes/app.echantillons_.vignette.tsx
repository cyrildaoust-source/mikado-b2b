import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { stockThumbs } from "../services/sample-stock.server";
import { norm } from "../domain/sample-stock";
import { sized } from "../components/catalog/image";
import { VITRA_IMAGE, vitraSwatch } from "../domain/vitra-materials";

// Vignette d'un échantillon (13/12/2026). Vitra : la photo de l'échantillon
// dans sa bibliothèque couleurs et matières, jamais un meuble (Cyril). Autres
// marques, tissus et tapis : la photo Shopify de la couleur, lue sur les
// fiches du modèle. Chargée image par image, à l'affichage.

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) return new Response(null, { status: 403 });
  const url = new URL(request.url);
  const vendor = (url.searchParams.get("marque") || "").slice(0, 150);
  const model = (url.searchParams.get("modele") || "").slice(0, 150);
  const finish = (url.searchParams.get("finition") || "").slice(0, 200);
  if (!vendor || !finish) return new Response(null, { status: 404 });
  if (norm(vendor) === "vitra") {
    const group = (url.searchParams.get("groupe") || "").slice(0, 120);
    const img = vitraSwatch(model, finish, group);
    return VITRA_IMAGE.test(img)
      ? new Response(null, { status: 302, headers: { Location: img, "Cache-Control": "private, max-age=86400" } })
      : new Response(null, { status: 404, headers: { "Cache-Control": "private, max-age=3600" } });
  }
  if (!model) return new Response(null, { status: 404 });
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
