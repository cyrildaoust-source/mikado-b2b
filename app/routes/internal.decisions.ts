import type { LoaderFunctionArgs } from "react-router";
import { cronAuthorized } from "../services/cron-auth.server";
import { runDailyJobs } from "../services/cron.server";

/**
 * Tâche planifiée Vercel (vercel.json, une fois par jour). Vercel envoie
 * « Authorization: Bearer $CRON_SECRET ». Sans secret configuré, rien ne tourne.
 * Le détail des tâches est dans services/cron.server.ts.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  if (!cronAuthorized(request)) return new Response("Non autorisé", { status: 401 });
  const { ok, body } = await runDailyJobs();
  return Response.json(body, { status: ok ? 200 : 500 });
}
