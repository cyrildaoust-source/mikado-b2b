import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { presentation } from "../services/pro-price.server";
import { assertQuoteAccess } from "../services/quotes.server";
import { siteSheet } from "../services/site-sheet.server";
import { audit } from "../services/audit-log.server";

/** Constat 50 : bordereau CSV, version chantier (sans prix) ou interne. */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  // Constat 13 : route de ressource, le garde de routes/app ne la couvre pas.
  if (presentation(request)) throw redirect("/app/catalogue");
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const mode = new URL(request.url).searchParams.get("version") === "interne" ? "interne" : "chantier";
  const { csv, name } = await siteSheet(c.shop, id, mode);
  await audit({ kind: "project.sheet", shop: c.shop, actor: c.actor, ref: id, detail: { version: mode } });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
