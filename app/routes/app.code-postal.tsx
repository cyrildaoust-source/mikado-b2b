import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { citiesFor } from "../services/postcodes.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user && !c.embedded) throw new Response("Introuvable", { status: 404 });
  const cp = (new URL(request.url).searchParams.get("cp") || "").trim().slice(0, 4);
  return Response.json(
    { cities: citiesFor(cp) },
    { headers: { "Cache-Control": "private, max-age=86400" } },
  );
}
