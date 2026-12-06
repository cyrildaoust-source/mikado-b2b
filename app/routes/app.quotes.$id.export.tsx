import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { presentation } from "../services/pro-price.server";
import { assertQuoteAccess } from "../services/quotes.server";
import { exportProject } from "../services/project-export.server";
import { audit } from "../services/audit-log.server";

/** Export complet du projet en ZIP (constat 04), pour qui a accès au devis. */
export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  // Constat 13 : route de ressource, le garde de routes/app ne la couvre pas.
  if (presentation(request)) throw redirect("/app/catalogue");
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const { bytes, name } = await exportProject(c.shop, id);
  await audit({ kind: "project.export", shop: c.shop, actor: c.actor, ref: id });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
