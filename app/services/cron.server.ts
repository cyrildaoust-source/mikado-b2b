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

/**
 * Passage quotidien : rappels des acceptations sans contresignature après 48 h,
 * reprise des reçus clients en échec (constat 35), purge du suivi d'usage de
 * plus de 12 mois, contrôle du moteur PDF et relecture des listes
 * d'échantillons. Chaque tâche tourne seule et date
 * son succès (constat 83).
 */
export async function runDailyJobs() {
  const reminders = await runJob("reminders", remindOverdue);
  const receipts = await runJob("receipts", () => retryOutbox());
  const purge = await runJob("purge", async () => (await purgeActivity()) + (await purgeSecurityTraces()));
  const pdf = await runJob("pdf", () => pdfSelfCheck());
  // Listes d'échantillons relues chaque nuit : le matin, la page s'ouvre d'un coup.
  // Hors des tâches suivies : un échec ici ne mérite pas d'alerte, la page relit seule.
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
