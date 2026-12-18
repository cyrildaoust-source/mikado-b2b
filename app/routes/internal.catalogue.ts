import type { LoaderFunctionArgs } from "react-router";
import { standaloneAdmin, standaloneShop } from "../services/admin-client.server";
import { refreshCatalogIndex } from "../services/catalog-snapshot.server";
import { cronAuthorized } from "../services/internal.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!cronAuthorized(request)) return new Response("Non autorisé", { status: 401 });
  await refreshCatalogIndex(standaloneAdmin(), standaloneShop());

  return new Response("ok", { headers: { "Cache-Control": "no-store" } });
}
