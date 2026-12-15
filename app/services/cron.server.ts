import { remindOverdue } from "./decision.server";
import { purgeActivity, purgeSecurityTraces } from "./activity.server";
import { pdfSelfCheck } from "./browser.server";
import { runJob } from "./jobs.server";
import { retryOutbox } from "./outbox.server";
import { standaloneAdmin } from "./admin-client.server";
import { warmSamples } from "./sample-stock.server";
import { publishAllStatuses } from "./program-status.server";
import { standaloneShop } from "./admin-client.server";
// Ces deux modules déclarent leurs gabarits d'envoi au chargement : la reprise
// des reçus en échec en a besoin. Importés ici, dans un module serveur, parce
// qu'un import sans nom dans une route casse la construction du client.
import "./feedback.server";
import "./orders.server";
import "./delivery-issues.server";

export async function runDailyJobs() {
  const reminders = await runJob("reminders", remindOverdue);
  const receipts = await runJob("receipts", () => retryOutbox());
  const purge = await runJob("purge", async () => (await purgeActivity()) + (await purgeSecurityTraces()));
  const pdf = await runJob("pdf", () => pdfSelfCheck());
  const samples = await warmSamples(standaloneAdmin(), true).catch(() => null);
  // Audit S2 : statut du programme publié sur l'entreprise Shopify quand il change.
  const statuses = await (async () => publishAllStatuses(standaloneShop(), standaloneAdmin()))().catch(() => null);
  const ok = reminders.ok && receipts.ok && purge.ok && pdf.ok;
  return {
    ok,
    body: {
      reminded: reminders.ok ? reminders.result : null,
      receipts: receipts.ok ? receipts.result : null,
      purged: purge.ok ? purge.result : null,
      pdf: pdf.ok,
      samples,
      statuses,
      failed: [!reminders.ok && "reminders", !receipts.ok && "receipts", !purge.ok && "purge", !pdf.ok && "pdf"].filter(Boolean),
    },
  };
}
