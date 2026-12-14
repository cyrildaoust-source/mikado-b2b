import { redirect, type LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { recordPconOpen } from "../services/models3d-usage.server";
import { pconCatalogUrl } from "../domain/models3d";

/**
 * « Ouvrir dans pCon » : compte l'ouverture puis renvoie vers le catalogue pCon de
 * la marque (Cyril, 14/12/2026). Les clics décideront d'une licence pCon plus tard.
 * Seule une marque de PCON_CATALOGS a une adresse : rien d'autre n'est redirigé.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const vendor = params.vendor || "";
  const url = pconCatalogUrl(vendor);
  if (!url) throw new Response("Marque sans catalogue pCon", { status: 404 });
  const product = new URL(request.url).searchParams.get("p") || "";
  if (!c.demo) await recordPconOpen({ shop: c.shop, actor: c.actor, vendor, product });
  return redirect(url);
}
