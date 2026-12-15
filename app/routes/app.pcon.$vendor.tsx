import { redirect, type LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { recordPconOpen } from "../services/models3d-usage.server";
import { isPconVendor, PCON_CATALOGS } from "../domain/models3d";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const vendor = params.vendor || "";
  if (!isPconVendor(vendor)) throw new Response("Marque sans catalogue pCon", { status: 404 });
  const product = new URL(request.url).searchParams.get("p") || "";
  if (!c.demo) await recordPconOpen({ shop: c.shop, actor: c.actor, vendor, product });
  return redirect(PCON_CATALOGS[vendor]);
}
