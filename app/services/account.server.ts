import { ownerWhere, type OwnerScope } from "./context.server";
import db from "../db.server";
import { accountFeed } from "../domain/account";

/** Fenêtre de « ce qu'il se passe » : 90 jours. */
const WINDOW_DAYS = 90;

/** Journal des devis d'un compte (tous pour Mikado Deco). Lecture seule. */
export async function loadFeed(shop: string, ownerId: OwnerScope, now = new Date()) {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const quotes = await db.quote.findMany({
    where: { shop, ...ownerWhere(ownerId) },
    orderBy: { updatedAt: "desc" },
    take: 200,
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
          acceptedAt: true,
          direct: true,
          clientFirstName: true,
          clientLastName: true,
          architectSignedAt: true,
          invoicedAt: true,
        },
      },
      brandOrders: { select: { vendor: true, orderedAt: true, arrivedAt: true } },
    },
  });
  return accountFeed(quotes, since);
}
