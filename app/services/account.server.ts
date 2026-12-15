import { ownerWhere, type OwnerScope } from "./context.server";
import db from "../db.server";
import {
  FEED_ACTOR,
  feedEvents,
  feedPage,
  type FeedActor,
} from "../domain/account";

export const WINDOW_DAYS = 90;

export async function loadFeed(
  shop: string,
  ownerId: OwnerScope,
  now = new Date(),
  page = 1,
  actor: FeedActor | null = null,
) {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const after = { gte: since };
  const credits = {
    ...(ownerId === null ? {} : { referrerId: Array.isArray(ownerId) ? { in: ownerId } : ownerId }),
    OR: [{ createdAt: after }, { cancelledAt: after }],
  };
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
        { decisions: { some: { creditUses: { some: credits } } } },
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
          creditUses: {
            where: credits,
            select: { amount: true, createdAt: true, cancelledAt: true },
          },
        },
      },
      brandOrders: {
        select: { vendor: true, orderedAt: true, arrivedAt: true },
      },
    },
  });
  return {
    ...feedPage(
      feedEvents(quotes, since).filter(
        (e) => !actor || FEED_ACTOR[e.kind] === actor,
      ),
      page,
    ),
    windowDays: WINDOW_DAYS,
    actor,
  };
}
