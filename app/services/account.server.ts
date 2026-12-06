import { ownerWhere, type OwnerScope } from "./context.server";
import db from "../db.server";
import {
  FEED_ACTOR,
  feedEvents,
  feedPage,
  type FeedActor,
} from "../domain/account";

/** Fenêtre de « ce qu'il se passe » : 90 jours. */
export const WINDOW_DAYS = 90;

/**
 * Journal des devis d'un compte (tous pour Mikado Deco). Lecture seule.
 * Constat 60 : les dossiers retenus sont ceux qui ont un événement dans la
 * fenêtre, quelle que soit leur date de modification ; règlement, avoir et
 * crédit de parrainage en font partie. Le journal se pagine sur l'ensemble.
 */
export async function loadFeed(
  shop: string,
  ownerId: OwnerScope,
  now = new Date(),
  page = 1,
  actor: FeedActor | null = null,
) {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const after = { gte: since };
  // Crédit de parrainage imputé sur une facture : sans relation Prisma vers la
  // décision, on le relit par identifiant, avant les dossiers qu'il fait entrer.
  const uses = await db.referralCreditUse.findMany({
    where: {
      decisionId: { not: null },
      ...(ownerId === null ? {} : { referrerId: Array.isArray(ownerId) ? { in: ownerId } : ownerId }),
      OR: [{ createdAt: after }, { cancelledAt: after }],
    },
    select: {
      decisionId: true,
      amount: true,
      createdAt: true,
      cancelledAt: true,
    },
  });
  const creditIds = uses.map((u) => u.decisionId!);
  const quotes = await db.quote.findMany({
    where: {
      shop,
      ...ownerWhere(ownerId),
      OR: [
        { deliveredAt: after },
        { revisions: { some: { sentAt: after } } },
        { shares: { some: { firstViewedAt: after } } },
        { feedbacks: { some: { createdAt: after } } },
        {
          decisions: {
            some: {
              OR: [
                { acceptedAt: after },
                { architectSignedAt: after },
                { invoicedAt: after },
                { paidAt: after },
                { creditedAt: after },
              ],
            },
          },
        },
        {
          brandOrders: {
            some: { OR: [{ orderedAt: after }, { arrivedAt: after }] },
          },
        },
        ...(creditIds.length
          ? [{ decisions: { some: { id: { in: creditIds } } } }]
          : []),
      ],
    },
    select: {
      id: true,
      title: true,
      customer: true,
      number: true,
      deliveredAt: true,
      revisions: { select: { sentAt: true, publishedNumber: true } },
      shares: { select: { firstViewedAt: true } },
      feedbacks: { select: { createdAt: true, name: true } },
      decisions: {
        select: {
          id: true,
          acceptedAt: true,
          direct: true,
          clientFirstName: true,
          clientLastName: true,
          architectSignedAt: true,
          invoicedAt: true,
          paidAt: true,
          creditedAt: true,
          creditedMerchandise: true,
        },
      },
      brandOrders: {
        select: { vendor: true, orderedAt: true, arrivedAt: true },
      },
    },
  });
  const byDecision = new Map<number, typeof uses>();
  for (const u of uses)
    byDecision.set(u.decisionId!, [
      ...(byDecision.get(u.decisionId!) ?? []),
      u,
    ]);
  const withCredit = quotes.map((q) => ({
    ...q,
    decisions: q.decisions.map((d) => ({
      ...d,
      creditUses: byDecision.get(d.id) ?? [],
    })),
  }));
  return {
    ...feedPage(
      feedEvents(withCredit, since).filter(
        (e) => !actor || FEED_ACTOR[e.kind] === actor,
      ),
      page,
    ),
    windowDays: WINDOW_DAYS,
    actor,
  };
}
