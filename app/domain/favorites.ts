/**
 * Favoris des architectes (Cyril, 07/12/2026) : chaque compte garde les
 * produits du catalogue qu'il veut retrouver d'un projet à l'autre. Le
 * favori vise le produit (le modèle), pas une finition : la finition se
 * choisit à l'ajout au devis, comme depuis le catalogue.
 */

/** Au-delà, la recherche Shopify des favoris deviendrait trop longue. */
export const FAVORITES_MAX = 250;

/** Adresse des ajouts et retraits (réponses JSON). */
export const FAVORITES_API = "/app/favoris/api";

/** Identifiant numérique d'un produit Shopify, ou null s'il n'en est pas un. */
export function favoriteId(value: unknown): string | null {
  const s = String(value ?? "").trim();
  return /^\d{1,20}$/.test(s) ? s : null;
}

/** Dossiers par compte, et produits par dossier. */
export const FOLDERS_MAX = 50;
export const FOLDER_NAME_MAX = 60;

/** Nom de dossier nettoyé (espaces réduits), ou null s'il est vide ou trop long. */
export function folderName(value: unknown): string | null {
  const s = String(value ?? "").replace(/\s+/g, " ").trim();
  return s && s.length <= FOLDER_NAME_MAX ? s : null;
}

/** Finition d'un produit Shopify (gid de variante), ou null. */
export function variantGid(value: unknown): string | null {
  const s = String(value ?? "").trim();
  return /^gid:\/\/shopify\/ProductVariant\/\d{1,20}$/.test(s) ? s : null;
}

export type FavoriteFolder = {
  id: number;
  name: string;
  items: { productId: string; variantId: string | null }[];
};
