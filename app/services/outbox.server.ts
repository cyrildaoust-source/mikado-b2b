import type { Prisma } from "@prisma/client";
import db from "../db.server";
import { mikadoAlertEmail, sendMail, type Mail } from "./mail.server";

/**
 * File d'envoi des avis liés à un événement (constat 90). L'événement
 * (acceptation, commande directe, retour du client…) écrit dans sa
 * transaction une ligne par message et par destinataire ; le message part
 * juste après, puis la tâche quotidienne reprend ceux qui ont échoué. Une ligne
 * envoyée ne repart jamais (réservation et clé d'idempotence Resend). Après
 * MAX_ATTEMPTS échecs, Mikado Deco est prévenu une fois, sans donnée client.
 *
 * Le contenu est recalculé à l'envoi par un « rédacteur » enregistré par genre :
 * destinataire relu (constat 87), aucun texte de client copié dans la file.
 */
export type Builder = (refId: number) => Promise<Mail | null>;
const builders = new Map<string, Builder>();

export function registerMail(kind: string, builder: Builder) {
  builders.set(kind, builder);
}

export const MAX_ATTEMPTS = 5;
const CLAIM_MINUTES = 10;
const RETRY_DAYS = 7;

type Tx = Prisma.TransactionClient | typeof db;

/** Inscrit un message dans la transaction de l'événement. Sans effet s'il existe déjà. */
export async function enqueueMail(tx: Tx, kind: string, refId: number) {
  const key = `${kind}-${refId}`;
  await tx.mailOutbox.upsert({ where: { key }, create: { key, kind, refId }, update: {} });
  return key;
}

export type Delivery = "sent" | "done" | "busy" | "failed" | "none";

/** Envoie un message de la file s'il n'est pas déjà parti. N'échoue jamais. */
export async function deliver(key: string, now = new Date()): Promise<Delivery> {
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
    const build = builders.get(row.kind);
    const mail = build ? await build(row.refId) : null;
    if (!build) reason = "no-builder";
    else if (!mail) {
      // Plus rien à dire (destinataire absent, événement annulé) : la ligne se ferme.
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

/** Prévient Mikado Deco une seule fois pour une ligne : genre et numéro, rien d'autre. */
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

/** Tâche quotidienne : reprend les messages récents en échec, les plus anciens d'abord. */
export async function retryOutbox(now = new Date()) {
  let sent = 0;
  let after = 0;
  // Par lots ordonnés, un seul essai par ligne et par passage.
  for (;;) {
    const rows = await db.mailOutbox.findMany({
      where: {
        id: { gt: after },
        sentAt: null,
        attempts: { lt: MAX_ATTEMPTS },
        createdAt: { gt: new Date(now.getTime() - RETRY_DAYS * 86_400_000) },
      },
      orderBy: { id: "asc" },
      select: { id: true, key: true },
      take: 50,
    });
    for (const r of rows) if ((await deliver(r.key, now)) === "sent") sent++;
    if (rows.length < 50) break;
    after = rows[rows.length - 1].id;
  }
  return sent;
}

/**
 * Rappels de contresignature (table DecisionReminder) : envoi unique d'un
 * message lié à une décision : réservation, envoi, marque.
 * Rend sent (parti maintenant), done (déjà parti), busy (réservé par un autre
 * passage) ou failed (échec noté, à retenter).
 */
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
