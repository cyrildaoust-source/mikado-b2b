import db from "../db.server";
import { money, quoteSchema } from "../domain/quote";
import type { Seller } from "../domain/seller";
import { sendMail, type Mail } from "./mail.server";
import { renderMail } from "./mail-layout.server";
import { clientSignedPdf } from "./share.server";

/**
 * Constat 35 : reçu durable au client après son accord, puis à la confirmation
 * de la commande ou à la réouverture du devis. Un message par décision et par
 * événement (table DecisionReminder, genre « client-… »), marqué envoyé
 * seulement quand le fournisseur l'a accepté. Un échec est retenté par la
 * tâche des rappels, jamais deux fois le même message (réservation et clé
 * d'idempotence). Seuls les événements survenus après la mise en service
 * créent une ligne : aucun client existant ne reçoit de message rétroactif.
 * Sans adresse e-mail du client sur le devis, rien ne part : la page du lien
 * reste le reçu (PDF signé à télécharger).
 */
export type ClientEvent = "client-accepted" | "client-signed" | "client-reopened";

const CLAIM_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RETRY_DAYS = 7;

/**
 * Envoi unique d'un message lié à une décision : réservation, envoi, marque.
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
  const res = await sendMail({ ...mail, idempotencyKey: `decision-${decisionId}-${kind}` });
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

const when = (d: Date) =>
  d.toLocaleString("fr-BE", { timeZone: "Europe/Brussels", dateStyle: "long", timeStyle: "short" });

async function noticeMail(decisionId: number, kind: ClientEvent): Promise<Mail | null> {
  const d = await db.quoteDecision.findUnique({
    where: { id: decisionId },
    include: {
      quote: { select: { id: true, number: true, createdAt: true } },
      revision: {
        select: { id: true, pdf: true, publishedNumber: true, state: true, documentMeta: true },
      },
    },
  });
  if (!d || d.direct) return null;
  const parsed = quoteSchema.safeParse(JSON.parse(d.revision.state));
  const to = parsed.success ? parsed.data.email.trim() : "";
  if (!to) return null;
  const seller: Seller | null = d.revision.documentMeta ? JSON.parse(d.revision.documentMeta) : null;
  const from = seller?.name || "Mikado Deco";
  const project = parsed.success ? parsed.data.project : "";
  const ref = `${d.quote.number || ""}${d.revision.publishedNumber ? ` · révision R${d.revision.publishedNumber}` : ""}`.replace(/^ · /, "");
  const who = `${d.clientFirstName} ${d.clientLastName}`;
  const rows = [
    { label: "Proposition de", value: from },
    { label: "Projet", value: project },
    ...(ref ? [{ label: "Référence", value: ref }] : []),
    { label: "Accord donné par", value: who },
    { label: "Accord enregistré le", value: `${when(d.acceptedAt)} (heure de Bruxelles)` },
    { label: "Total", value: `${money(d.gross)} TVAC`, strong: true },
  ];
  const base = { to: [to], ...(seller?.email ? { replyTo: seller.email } : {}) };
  if (kind === "client-accepted") {
    const pdf = await clientSignedPdf(d.quote, d.revision);
    return {
      ...base,
      subject: `Votre accord est enregistré : ${project}${d.quote.number ? ` (${d.quote.number})` : ""}`,
      ...(pdf ? { attachments: [{ filename: pdf.name, content: pdf.bytes }] } : {}),
      ...renderMail({
        preheader: `Accord enregistré le ${when(d.acceptedAt)}. ${from} doit encore confirmer la commande.`,
        meta: [d.quote.number],
        title: "Votre accord est enregistré.",
        lead: `Voici le reçu de votre accord.${pdf ? " L’exemplaire signé est joint en PDF : gardez-le." : ""}`,
        blocks: [
          { kind: "rows", rows },
          {
            kind: "note",
            text: `Prochaine étape : ${from} confirme la commande. Vous recevrez un message à ce moment-là. Pour toute question, répondez à cet e-mail.`,
          },
        ],
      }),
    };
  }
  if (kind === "client-signed") {
    if (!d.architectSignedAt) return null;
    return {
      ...base,
      subject: `Commande confirmée : ${project}${d.quote.number ? ` (${d.quote.number})` : ""}`,
      ...renderMail({
        preheader: `${from} a confirmé votre commande le ${when(d.architectSignedAt)}.`,
        meta: [d.quote.number],
        title: "Votre commande est confirmée.",
        lead: `${from} a confirmé le ${when(d.architectSignedAt)} la commande que vous avez acceptée.`,
        blocks: [{ kind: "rows", rows }],
      }),
    };
  }
  if (!d.reopenedAt) return null;
  return {
    ...base,
    subject: `Proposition rouverte : ${project}${d.quote.number ? ` (${d.quote.number})` : ""}`,
    ...renderMail({
      preheader: `${from} a rouvert la proposition pour la réviser.`,
      meta: [d.quote.number],
      title: "La proposition est rouverte.",
      lead: `${from} a rouvert le ${when(d.reopenedAt)} la proposition que vous aviez acceptée, pour la réviser. Une nouvelle version vous sera proposée ; l’ancien lien ne permet plus d’accepter.`,
      blocks: [{ kind: "rows", rows }],
    }),
  };
}

/**
 * À appeler juste après l'événement. N'échoue jamais : un envoi raté reste en
 * file pour retryClientNotices.
 */
export async function notifyClient(decisionId: number, kind: ClientEvent, now = new Date()) {
  try {
    const mail = await noticeMail(decisionId, kind);
    if (!mail) return "none" as const;
    return await deliverOnce(decisionId, kind, mail, now);
  } catch (e) {
    console.error(`[reçu client] ${kind} décision ${decisionId}`, e);
    // Erreur avant l'envoi (PDF, base) : la ligne reste en file pour la reprise.
    await db.decisionReminder
      .upsert({
        where: { decisionId_kind: { decisionId, kind } },
        create: { decisionId, kind, lastError: "preparation" },
        update: { lastError: "preparation" },
      })
      .catch(() => {});
    return "failed" as const;
  }
}

/** Reprise des reçus en échec : récents, peu tentés, jamais déjà envoyés. */
export async function retryClientNotices(now = new Date()) {
  const rows = await db.decisionReminder.findMany({
    where: {
      kind: { startsWith: "client-" },
      sentAt: null,
      attempts: { lt: MAX_ATTEMPTS },
      createdAt: { gt: new Date(now.getTime() - RETRY_DAYS * 86_400_000) },
    },
    select: { decisionId: true, kind: true },
    take: 50,
  });
  let sent = 0;
  for (const r of rows)
    if ((await notifyClient(r.decisionId, r.kind as ClientEvent, now)) === "sent") sent++;
  return sent;
}
