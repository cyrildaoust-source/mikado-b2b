import type { Prisma } from "@prisma/client";
import db from "../db.server";
import { mikadoAlertEmail, sendMail, type Mail } from "./mail.server";

export type Builder = (refId: number) => Promise<Mail | null>;
const builders = new Map<string, Builder>();

export function registerMail(kind: string, builder: Builder) {
  builders.set(kind, builder);
}

export const MAX_ATTEMPTS = 5;
const CLAIM_MINUTES = 10;
const RETRY_DAYS = 7;

type Tx = Prisma.TransactionClient | typeof db;

export async function enqueueMail(tx: Tx, kind: string, refId: number) {
  const key = `${kind}-${refId}`;
  await tx.mailOutbox.upsert({ where: { key }, create: { key, kind, refId }, update: {} });
  return key;
}

export type Delivery = "sent" | "done" | "busy" | "failed" | "none";

export async function deliver(
  key: string,
  build?: Builder,
  now = new Date(),
): Promise<Delivery> {
  const row = await db.mailOutbox.findUnique({ where: { key } });
  if (!row) return "none";
  if (row.sentAt) return "done";
  const stale = new Date(now.getTime() - CLAIM_MINUTES * 60_000);
  const claimed = await db.mailOutbox.updateMany({
    where: { id: row.id, sentAt: null, OR: [{ claimedAt: null }, { claimedAt: { lt: stale } }] },
    data: { claimedAt: now, attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) return "busy";
  let reason: string;
  try {
    const builder = build ?? builders.get(row.kind);
    const mail = builder ? await builder(row.refId) : null;
    if (!builder) reason = "no-builder";
    else if (!mail) {
      await db.mailOutbox.update({
        where: { id: row.id },
        data: { sentAt: now, providerId: null, lastError: "nothing-to-send" },
      });
      return "none";
    } else {
      const res = await sendMail({ ...mail, idempotencyKey: key, tag: key });
      if (res.sent) {
        await db.mailOutbox.update({
          where: { id: row.id },
          data: { sentAt: new Date(), providerId: res.id, lastError: null },
        });
        return "sent";
      }
      reason = res.reason;
    }
  } catch (e) {
    console.error(`[file d'envoi] ${key} : ${e instanceof Error ? e.name : "erreur"}`);
    reason = "preparation";
  }
  await db.mailOutbox.update({ where: { id: row.id }, data: { claimedAt: null, lastError: reason } });
  if (row.attempts + 1 >= MAX_ATTEMPTS) await alertOnce(row.id, key, `${MAX_ATTEMPTS} essais sans succès (${reason})`);
  return "failed";
}

export async function alertOnce(id: number, key: string, why: string) {
  const first = await db.mailOutbox.updateMany({
    where: { id, alertedAt: null },
    data: { alertedAt: new Date() },
  });
  if (first.count !== 1) return;
  await sendMail({
    to: [mikadoAlertEmail()],
    subject: "Mikado Pro : un e-mail n'est pas arrivé",
    text: `Le message « ${key} » n'a pas été remis : ${why}. Ouvrez le dossier correspondant dans Mikado Pro et prévenez le destinataire autrement.`,
    tag: `alerte-${key}`,
  }).catch(() => null);
}

export async function retryOutbox(now = new Date()) {
  let sent = 0;
  let after = 0;
  for (;;) {
    const rows = await db.mailOutbox.findMany({
      where: {
        id: { gt: after },
        sentAt: null,
        attempts: { lt: MAX_ATTEMPTS },
        createdAt: { gt: new Date(now.getTime() - RETRY_DAYS * 86_400_000) },
      },
      orderBy: { id: "asc" },
      select: { id: true, key: true, kind: true },
      take: 50,
    });
    for (const r of rows)
      if ((await deliver(r.key, builders.get(r.kind), now)) === "sent") sent++;
    if (rows.length < 50) break;
    after = rows[rows.length - 1].id;
  }
  return sent;
}

export async function deliverOnce(
  decisionId: number,
  kind: string,
  mail: Mail,
  now = new Date(),
): Promise<"sent" | "done" | "busy" | "failed"> {
  const r = await db.decisionReminder.upsert({
    where: { decisionId_kind: { decisionId, kind } },
    create: { decisionId, kind },
    update: {},
  });
  if (r.sentAt) return "done";
  const stale = new Date(now.getTime() - CLAIM_MINUTES * 60_000);
  const claimed = await db.decisionReminder.updateMany({
    where: { id: r.id, sentAt: null, OR: [{ claimedAt: null }, { claimedAt: { lt: stale } }] },
    data: { claimedAt: now, attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) return "busy";
  const key = `decision-${decisionId}-${kind}`;
  const res = await sendMail({ ...mail, idempotencyKey: key, tag: key });
  if (res.sent) {
    await db.decisionReminder.update({
      where: { id: r.id },
      data: { sentAt: new Date(), providerId: res.id, lastError: null },
    });
    return "sent";
  }
  await db.decisionReminder.update({
    where: { id: r.id },
    data: { claimedAt: null, lastError: res.reason },
  });
  return "failed";
}
