import type { LoaderFunctionArgs } from "react-router";
import { remindOverdue } from "../services/decision.server";
import { purgeActivity, purgeSecurityTraces } from "../services/activity.server";
import { pdfSelfCheck } from "../services/browser.server";
import { cronAuthorized } from "../services/cron-auth.server";
import { runJob } from "../services/jobs.server";
import { retryOutbox } from "../services/outbox.server";
import "../services/feedback.server";
import "../services/orders.server";

/**
 * Tâche planifiée Vercel (vercel.json, une fois par jour) : rappels des
 * acceptations sans contresignature après 48 h. Vercel envoie
 * « Authorization: Bearer $CRON_SECRET ». Sans secret configuré, rien ne tourne.
 * Le même passage efface le suivi d'usage de plus de 12 mois et contrôle le
 * moteur PDF, et reprend les reçus clients en échec (constat 35). Chaque tâche tourne seule et date son succès (constat 83).
 */
export async function loader({ request }: LoaderFunctionArgs) {
  if (!cronAuthorized(request)) return new Response("Non autorisé", { status: 401 });
  const reminders = await runJob("reminders", remindOverdue);
  const receipts = await runJob("receipts", () => retryOutbox());
  const purge = await runJob("purge", async () => (await purgeActivity()) + (await purgeSecurityTraces()));
  const pdf = await runJob("pdf", () => pdfSelfCheck());
  const ok = reminders.ok && receipts.ok && purge.ok && pdf.ok;
  return Response.json(
    {
      reminded: reminders.ok ? reminders.result : null,
      receipts: receipts.ok ? receipts.result : null,
      purged: purge.ok ? purge.result : null,
      pdf: pdf.ok,
      failed: [!reminders.ok && "reminders", !receipts.ok && "receipts", !purge.ok && "purge", !pdf.ok && "pdf"].filter(Boolean),
    },
    { status: ok ? 200 : 500 },
  );
}
