import db from "../db.server";
import { buildJournal, JOURNAL_DAYS } from "../domain/journal";
import { LIVE_DECISION_STATUS } from "../domain/quote-status";

export { JOURNAL_DAYS };

export async function adminJournal(
  shop: string,
  { userId = null, now = new Date(), limit = 80 }: { userId?: number | null; now?: Date; limit?: number } = {},
) {
  const since = new Date(now.getTime() - JOURNAL_DAYS * 86_400_000);
  const after = { gte: since };
  const quotes = await db.quote.findMany({
    where: {
      shop,
      AND: userId ? { OR: [
        { ownerId: userId },
        { decisions: { some: { architectUserId: userId, architectSignedAt: after } } },
      ] } : undefined,
      OR: [
        { updatedAt: after },
        { shares: { some: { OR: [{ createdAt: after }, { lastViewedAt: after }] } } },
        { feedbacks: { some: { createdAt: after } } },
        {
          decisions: {
            some: {
              OR: [
                { acceptedAt: after },
                { architectSignedAt: after },
                { invoicedAt: after },
                { paidAt: after },
              ],
            },
          },
        },
      ],
    },
    select: {
      id: true,
      title: true,
      customer: true,
      createdAt: true,
      owner: { select: { id: true, name: true } },
      shares: {
        select: {
          createdAt: true,
          firstViewedAt: true,
          lastViewedAt: true,
          views: true,
          revision: { select: { publishedNumber: true } },
        },
      },
      revisions: {
        where: { sentAt: { not: null } },
        select: { publishedNumber: true, sentAt: true },
      },
      feedbacks: { select: { createdAt: true, name: true, message: true } },
      decisions: {
        select: {
          direct: true,
          clientFirstName: true,
          clientLastName: true,
          acceptedAt: true,
          gross: true,
          architectName: true,
          architectUserId: true,
          architectSignedAt: true,
          invoicedAt: true,
          paidAt: true,
        },
      },
      conversion: { select: { orderName: true, updatedAt: true } },
    },
  });
  const signers = quotes.flatMap((q) =>
    q.decisions.flatMap((d) => d.architectUserId ? [d.architectUserId] : []),
  );
  const accounts = await db.user.findMany({
    where: {
      role: "architect",
      OR: [{ createdAt: after }, { id: { in: signers } }],
      id: userId || undefined,
    },
    select: { id: true, name: true, createdAt: true, house: true },
  });
  return { since, entries: buildJournal(quotes, accounts, since, limit, userId) };
}

/** Devis d'un architecte pour sa fiche d'activité, avec l'état de leur lien client. */
export async function architectQuotes(shop: string, userId: number, take = 50, shared: number[] = []) {
  return db.quote.findMany({
    where: {
      shop,
      status: { not: "deleted" },
      OR: [
        { ownerId: userId },
        { id: { in: shared }, owner: { role: "architect", house: true } },
      ],
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take,
    include: {
      conversion: { select: { status: true } },
      decisions: { where: { status: LIVE_DECISION_STATUS }, select: { direct: true, status: true, deadline: true } },
      revisions: {
        where: { publishedNumber: { not: null } },
        orderBy: { version: "desc" },
        select: { version: true, publishedNumber: true, sentAt: true, pdfGeneratedAt: true },
      },
      shares: { select: { createdAt: true, views: true, lastViewedAt: true, revokedAt: true } },
    },
  });
}
