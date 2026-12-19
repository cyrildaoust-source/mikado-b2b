import type { LoaderFunctionArgs } from "react-router";
import { standaloneAdmin, standaloneShop } from "../services/admin-client.server";
import { syncCatalogBatch } from "../services/catalog-snapshot.server";
import { cronAuthorized } from "../services/internal.server";

export const config = { maxDuration: 300 };

export async function loader({ request }: LoaderFunctionArgs) {
  if (!cronAuthorized(request)) return new Response("Non autorisé", { status: 401 });
  // Réserver la dernière minute aux éventuelles relances Shopify et à l’écriture.
  const start = Date.now();
  const result = await syncCatalogBatch(standaloneAdmin(), standaloneShop(), (config.maxDuration - 60) * 1000);
  const { status, pages, resumed } = result;
  console.info("[catalogue]", JSON.stringify({
    status, pages, resumed, elapsedMs: Date.now() - start,
    ...(status !== "busy" && { mode: result.mode, count: result.count }),
  }));

  return new Response(status === "complete" ? "ok" : status, {
    status: status === "complete" ? 200 : 202, headers: { "Cache-Control": "no-store" },
  });
}
