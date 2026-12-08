import db from "../db.server";
import {
  FAVORITES_MAX,
  FOLDERS_MAX,
  FOLDER_NAME_MAX,
  favoriteId,
  folderName,
  variantGid,
  type FavoriteFolder,
} from "../domain/favorites";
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
    // Retiré des favoris : il quitte aussi les dossiers du compte.
    await db.$transaction([
      db.favoriteFolderItem.deleteMany({ where: { productId, folder: { userId } } }),
      db.favorite.deleteMany({ where: { userId, productId } }),
    ]);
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

/** Dossiers du compte, le plus ancien d'abord, avec leurs produits. */
export async function listFolders(userId: number): Promise<FavoriteFolder[]> {
  const rows = await db.favoriteFolder.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: FOLDERS_MAX,
    select: {
      id: true,
      name: true,
      items: {
        orderBy: { createdAt: "desc" },
        take: FAVORITES_MAX,
        select: { productId: true, variantId: true },
      },
    },
  });
  return rows;
}

function cleanName(value: unknown) {
  const name = folderName(value);
  if (!name)
    throw new Error(`Donnez un nom au dossier (${FOLDER_NAME_MAX} caractères au plus).`);
  return name;
}

async function ownFolder(userId: number, id: unknown) {
  const folder = await db.favoriteFolder.findFirst({
    where: { id: Number(id) || -1, userId },
    select: { id: true },
  });
  if (!folder) throw new Error("Ce dossier n'existe plus.");
  return folder.id;
}

/** Nouveau dossier. Un nom déjà pris (sans tenir compte des majuscules) est refusé. */
export async function createFolder(userId: number, name: unknown): Promise<number> {
  const clean = cleanName(name);
  const folders = await db.favoriteFolder.findMany({ where: { userId }, select: { name: true } });
  if (folders.length >= FOLDERS_MAX)
    throw new Error(`Vous avez déjà ${FOLDERS_MAX} dossiers. Supprimez-en un avant d'en créer un autre.`);
  if (folders.some((f) => f.name.toLowerCase() === clean.toLowerCase()))
    throw new Error(`Vous avez déjà un dossier « ${clean} ».`);
  return (await db.favoriteFolder.create({ data: { userId, name: clean } })).id;
}

export async function renameFolder(userId: number, id: unknown, name: unknown) {
  const folderId = await ownFolder(userId, id);
  const clean = cleanName(name);
  const other = await db.favoriteFolder.findFirst({
    where: { userId, id: { not: folderId }, name: { equals: clean, mode: "insensitive" } },
    select: { id: true },
  });
  if (other) throw new Error(`Vous avez déjà un dossier « ${clean} ».`);
  await db.favoriteFolder.update({ where: { id: folderId }, data: { name: clean } });
}

/** Supprime le dossier ; ses produits restent dans les favoris. */
export async function deleteFolder(userId: number, id: unknown) {
  await db.favoriteFolder.deleteMany({ where: { id: Number(id) || -1, userId } });
}

/**
 * Range un produit dans un dossier (il devient favori s'il ne l'était pas),
 * ou l'en sort. La finition vue au rangement est gardée pour l'ajout au devis.
 */
export async function setFolderItem(
  userId: number,
  id: unknown,
  product: unknown,
  variant: unknown,
  on: boolean,
) {
  const folderId = await ownFolder(userId, id);
  const productId = favoriteId(product);
  if (!productId) throw new Error("Produit inconnu.");
  if (!on) {
    await db.favoriteFolderItem.deleteMany({ where: { folderId, productId } });
    return;
  }
  await setFavorite(userId, productId, true);
  const known = await db.favoriteFolderItem.findUnique({
    where: { folderId_productId: { folderId, productId } },
    select: { productId: true },
  });
  if (!known && (await db.favoriteFolderItem.count({ where: { folderId } })) >= FAVORITES_MAX)
    throw new Error(`Ce dossier a déjà ${FAVORITES_MAX} produits.`);
  const variantId = variantGid(variant);
  await db.favoriteFolderItem.upsert({
    where: { folderId_productId: { folderId, productId } },
    create: { folderId, productId, variantId },
    update: variantId ? { variantId } : {},
  });
}
