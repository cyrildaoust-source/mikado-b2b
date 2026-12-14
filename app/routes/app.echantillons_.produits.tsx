import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { sampleProductCounts } from "../services/sample-stock.server";

// Nombre de produits du catalogue par échantillon (14/12/2026), pour le lien
// « Voir les produits » de « Mes échantillons ». Demandé par une famille au
// moment où elle s'ouvre ; rien n'est écrit sur Shopify.

const MAX = 120;

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) return Response.json({}, { status: 403 });
  const queries = new URL(request.url).searchParams
    .getAll("q")
    .map((q) => q.slice(0, 150))
    .slice(0, MAX);
  const counts = await sampleProductCounts(c.admin, queries).catch((e) => {
    console.warn("[échantillons] produits", e instanceof Error ? e.message.slice(0, 200) : e);
    return {};
  });
  return Response.json(counts, { headers: { "Cache-Control": "private, max-age=600" } });
}
