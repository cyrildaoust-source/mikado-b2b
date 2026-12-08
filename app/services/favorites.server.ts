import db from "../db.server";
import { FAVORITES_MAX, favoriteId } from "../domain/favorites";
import { canCreateQuotes, type Context } from "./context.server";

/**
 * Compte qui tient des favoris : un architecte (ou un compte boutique qui fait
 * des devis) connecté à l'outil pro. Ni l'admin Shopify, ni la démo anonyme,
 * ni le compte Mikado Deco, qui n'a pas de catalogue.
 */
export function favoritesOwner(c: Context): number | null {
  if (c.embedded || !c.user || c.user.id <= 0 || !canCreateQuotes(c)) return null;
  return c.user.id;
}

/** Produits favoris du compte, le plus récent d'abord. */
export async function listFavorites(userId: number): Promise<string[]> {
  const rows = await db.favorite.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { productId: true },
    take: FAVORITES_MAX,
  });
  return rows.map((r) => r.productId);
}

/** Ajoute ou retire un produit des favoris. Rejouer la même demande ne change rien. */
export async function setFavorite(
  userId: number,
  product: unknown,
  on: boolean,
): Promise<void> {
  const productId = favoriteId(product);
  if (!productId) throw new Error("Produit inconnu.");
  if (!on) {
    await db.favorite.deleteMany({ where: { userId, productId } });
    return;
  }
  const known = await db.favorite.findUnique({
    where: { userId_productId: { userId, productId } },
    select: { id: true },
  });
  if (known) return;
  if ((await db.favorite.count({ where: { userId } })) >= FAVORITES_MAX)
    throw new Error(
      `Vous avez déjà ${FAVORITES_MAX} favoris. Retirez-en un avant d'en ajouter un autre.`,
    );
  await db.favorite
    .create({ data: { userId, productId } })
    .catch((e: { code?: string }) => {
      // Deux clics presque simultanés : le second trouve le favori déjà posé.
      if (e?.code !== "P2002") throw e;
    });
}
