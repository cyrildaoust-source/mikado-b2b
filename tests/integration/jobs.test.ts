import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { JOB_LATE_MS, jobsHealth, runJob } from "../../app/services/jobs.server";
import { pdfSelfCheck } from "../../app/services/browser.server";
import { setMailTransport, type Mail } from "../../app/services/mail.server";

// Audit, constat 83 : tâches isolées, datées, alerte indépendante par tâche.
test("échec des rappels puis du PDF : alertes séparées, la purge tourne quand même", async () => {
  const mails: Mail[] = [];
  setMailTransport(async (m) => (mails.push(m), { sent: true as const, id: "t" }));
  try {
    await db.auditLog.deleteMany({ where: { kind: { in: ["job.ok", "job.failed"] } } });
    const r1 = await runJob("reminders", async () => {
      throw new TypeError("rappels");
    });
    const r2 = await runJob("purge", async () => 3);
    const r3 = await runJob("pdf", () =>
      pdfSelfCheck(async () => {
        throw new Error("chromium absent");
      }),
    );
    assert.equal(r1.ok, false);
    assert.equal(r2.ok, true);
    assert.equal(r3.ok, false);
    assert.equal(mails.length, 2, "une alerte par tâche en échec");
    assert.match(mails[0].subject, /Rappels/);
    assert.match(mails[1].subject, /moteur PDF/);

    const h = await jobsHealth();
    assert.equal(h.ok, false);
    const by = Object.fromEntries(h.jobs.map((j) => [j.name, j]));
    assert.equal(by.purge.late, false);
    assert.ok(by.purge.lastOk);
    assert.equal(by.reminders.failing, true);
    assert.equal(by.pdf.failing, true);

    // Le lendemain sans nouveau passage : la purge est en retard.
    const later = await jobsHealth(new Date(Date.now() + JOB_LATE_MS + 60_000));
    assert.equal(later.jobs.find((j) => j.name === "purge")!.late, true);

    // Rappels et PDF repartent : plus d'échec signalé.
    await runJob("reminders", async () => 0);
    await runJob("pdf", async () => 1);
    await runJob("receipts", async () => 0);
    assert.equal((await jobsHealth()).ok, true);
  } finally {
    setMailTransport(null);
  }
});

test("contrôle PDF réel : Chromium rend un PDF", async () => {
  assert.ok((await pdfSelfCheck()) > 500);
});
