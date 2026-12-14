import { remindOverdue } from "./decision.server";
import { purgeActivity, purgeSecurityTraces } from "./activity.server";
import { pdfSelfCheck } from "./browser.server";
import { runJob } from "./jobs.server";
import { retryOutbox } from "./outbox.server";
import { standaloneAdmin } from "./admin-client.server";
import { warmSamples } from "./sample-stock.server";
import { registerMailBuilders } from "./mail-builders.server";

export async function runDailyJobs() {
  registerMailBuilders();
  const reminders = await runJob("reminders", remindOverdue);
  const receipts = await runJob("receipts", () => retryOutbox());
  const purge = await runJob("purge", async () => (await purgeActivity()) + (await purgeSecurityTraces()));
  const pdf = await runJob("pdf", () => pdfSelfCheck());
  const samples = await warmSamples(standaloneAdmin(), true).catch(() => null);
  const ok = reminders.ok && receipts.ok && purge.ok && pdf.ok;
  return {
    ok,
    body: {
      reminded: reminders.ok ? reminders.result : null,
      receipts: receipts.ok ? receipts.result : null,
      purged: purge.ok ? purge.result : null,
      pdf: pdf.ok,
      samples,
      failed: [!reminders.ok && "reminders", !receipts.ok && "receipts", !purge.ok && "purge", !pdf.ok && "pdf"].filter(Boolean),
    },
  };
}
