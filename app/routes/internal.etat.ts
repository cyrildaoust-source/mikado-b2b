import type { LoaderFunctionArgs } from "react-router";
import { cronAuthorized } from "../services/cron-auth.server";
import { jobsHealth } from "../services/jobs.server";

export async function loader({ request }: LoaderFunctionArgs) {
  if (!cronAuthorized(request)) return new Response("Non autorisé", { status: 401 });
  const h = await jobsHealth();
  return Response.json(h, { status: h.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
