import type { LoaderFunctionArgs } from "react-router";
import { canAccessSamples, context } from "../services/context.server";
import { sampleProductCounts } from "../services/sample-stock.server";

const MAX = 120;

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user || !canAccessSamples(c)) return Response.json({}, { status: 403 });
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
