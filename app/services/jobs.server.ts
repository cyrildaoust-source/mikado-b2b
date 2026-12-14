import { z } from "zod";
import db from "../db.server";
import { audit } from "./audit-log.server";
import { keysOf } from "../domain/one-of";
import { mikadoAlertEmail, sendMail } from "./mail.server";

/**
 * Tâches planifiées isolées et datées (audit, constat 83). Chaque tâche tourne
 * seule : l'échec des rappels n'empêche plus la purge du suivi. Le dernier
 * succès et le dernier échec sont écrits au journal ; un échec prévient
 * Mikado Deco par e-mail, sans détail de client.
 */
export const JOBS = {
  reminders: "Rappels des acceptations à contresigner",
  receipts: "Reprise des e-mails en échec (file d’envoi)",
  purge: "Purge du suivi d'usage (12 mois) et des traces anti-abus",
  pdf: "Contrôle du moteur PDF",
} as const;
export type JobName = keyof typeof JOBS;

/** Une tâche quotidienne est en retard au-delà de 26 h sans succès. */
export const JOB_LATE_MS = 26 * 3600_000;

/** Durée d'une tâche réussie, et le nombre qu'elle rend quand c'en est un. */
type JobDetail = { ms: number; count?: number };
const countSchema = z.number();

export async function runJob<T>(name: JobName, fn: () => Promise<T>) {
  const started = Date.now();
  try {
    const result = await fn();
    const detail: JobDetail = { ms: Date.now() - started };
    const count = countSchema.safeParse(result);
    if (count.success) detail.count = count.data;
    await audit({ kind: "job.ok", ref: name, detail });
    return { ok: true as const, result };
  } catch (e) {
    const error = e instanceof Error ? e.name : "Erreur";
    console.error(`[tâche] ${name} en échec`, e);
    await audit({ kind: "job.failed", ref: name, detail: { error } });
    await sendMail({
      to: [mikadoAlertEmail()],
      subject: `Mikado Pro : tâche en échec (${JOBS[name]})`,
      text: `La tâche « ${JOBS[name]} » a échoué (${error}). Les autres tâches ont tourné normalement. Détail dans les journaux du serveur.`,
    }).catch(() => null);
    return { ok: false as const, error };
  }
}

/** État des tâches : dernier succès, dernier échec, retard. */
export async function jobsHealth(now = new Date()) {
  const rows = await Promise.all(
    keysOf(JOBS).map(async (name) => {
      const [ok, failed] = await Promise.all(
        ["job.ok", "job.failed"].map((kind) =>
          db.auditLog.findFirst({ where: { kind, ref: name }, orderBy: { at: "desc" }, select: { at: true } }),
        ),
      );
      const lastOk = ok?.at ?? null;
      const lastFailed = failed?.at ?? null;
      const late = !lastOk || now.getTime() - lastOk.getTime() > JOB_LATE_MS;
      const failing = !!lastFailed && (!lastOk || lastFailed > lastOk);
      return {
        name,
        label: JOBS[name],
        lastOk: lastOk?.toISOString() ?? null,
        lastFailed: lastFailed?.toISOString() ?? null,
        late,
        failing,
      };
    }),
  );
  const backlog = await backlogHealth(now);
  return {
    ok: rows.every((r) => !r.late && !r.failing) && !backlog.late,
    jobs: rows,
    backlog,
  };
}

/**
 * Constat 92 : âge du plus ancien dossier en attente. Une acceptation échue
 * sans rappel ou un e-mail en file depuis plus de 26 h signale un retard.
 */
export async function backlogHealth(now = new Date()) {
  const [overdue, oldestOverdue, pendingMails, oldestMail] = await Promise.all([
    db.quoteDecision.count({ where: { status: "accepted", deadline: { lte: now }, remindedAt: null } }),
    db.quoteDecision.findFirst({
      where: { status: "accepted", deadline: { lte: now }, remindedAt: null },
      orderBy: { deadline: "asc" },
      select: { deadline: true },
    }),
    db.mailOutbox.count({ where: { sentAt: null } }),
    db.mailOutbox.findFirst({ where: { sentAt: null }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  const hours = (d: Date | undefined) => (d ? Math.floor((now.getTime() - d.getTime()) / 3600_000) : 0);
  const overdueHours = hours(oldestOverdue?.deadline);
  const mailHours = hours(oldestMail?.createdAt);
  return {
    overdue,
    oldestOverdueHours: overdueHours,
    pendingMails,
    oldestPendingMailHours: mailHours,
    late: overdueHours * 3600_000 > JOB_LATE_MS || mailHours * 3600_000 > JOB_LATE_MS,
  };
}
