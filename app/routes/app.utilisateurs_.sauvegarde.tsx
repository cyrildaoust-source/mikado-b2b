import type { LoaderFunctionArgs } from "react-router";
import { context, requireAdmin } from "../services/context.server";
import { backupPro } from "../services/purge.server";

/** Sauvegarde JSON de l'outil pro, à télécharger avant de repartir de zéro. */
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  requireAdmin(c);
  const data = await backupPro(c.shop);
  const day = data.at.slice(0, 10);
  return new Response(JSON.stringify(data, null, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="sauvegarde-outil-pro-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
