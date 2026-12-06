import type { LoaderFunctionArgs } from "react-router";
import { cronAuthorized } from "../services/cron-auth.server";
import { jobsHealth } from "../services/jobs.server";

/**
 * État métier, séparé de la sonde légère /health (constat 83) : dernier
 * succès de chaque tâche planifiée, retard au-delà de 26 h, échec récent.
 * Même secret que les tâches planifiées. 503 si une tâche est en retard ou
 * en échec, pour une surveillance externe.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  if (!cronAuthorized(request)) return new Response("Non autorisé", { status: 401 });
  const h = await jobsHealth();
  return Response.json(h, { status: h.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
