/*
 * Élitis (elitis.fr) : le site lit son catalogue dans l'API Sylius publique
 * de backoffice.elitis.fr. /shop-api/taxons donne les catégories et leurs
 * collections, /shop-api/taxon-products/by-slug/<collection> les coloris.
 * Import voulu par Cyril le 26/11/2026 (« un maximum de tissus »).
 */

import { fieldOf } from "./fields";

export const ELITIS_API = "https://backoffice.elitis.fr";
const CDN = "https://d1znk9ex7ihxii.cloudfront.net/media/cache/square_big/";
const PATH = /^[0-9a-f]{2}\/[0-9a-f]{2}\/[\w.-]{1,200}\.(?:jpe?g|png|webp)$/i;
export const ELITIS_IMAGE = /^https:\/\/d1znk9ex7ihxii\.cloudfront\.net\/media\/cache\/square_big\/[0-9a-f]{2}\/[0-9a-f]{2}\/[\w.-]{1,200}\.(?:jpe?g|png|webp)$/i;
export const ELITIS_SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/;

export type ElitisCollection = { category: string; name: string; slug: string };
export type ElitisColour = { colour: string; image: string };

/** Collections des catégories de matières (les accessoires sont laissés de côté). */
export function elitisCollections(tree: unknown): ElitisCollection[] {
  const out: ElitisCollection[] = [];
  const seen = new Set<string>();
  for (const top of Array.isArray(tree) ? tree : []) {
    const category = fieldOf(top, "name");
    const children = fieldOf(top, "children");
    if (typeof category !== "string" || fieldOf(top, "slug") === "accessoire" || !Array.isArray(children)) continue;
    for (const child of children) {
      const name = fieldOf(child, "name");
      const slug = fieldOf(child, "slug");
      if (fieldOf(child, "enabled") === false || typeof name !== "string" || typeof slug !== "string") continue;
      if (!ELITIS_SLUG.test(slug) || seen.has(slug)) continue;
      seen.add(slug);
      out.push({ category: category.trim(), name: name.trim(), slug });
    }
  }
  return out;
}

/** Coloris d'une page de l'API : référence, nom et photo carrée de l'échantillon. */
export function elitisColours(page: unknown): ElitisColour[] {
  const items = fieldOf(page, "items");
  const out: ElitisColour[] = [];
  for (const it of Array.isArray(items) ? items : []) {
    const code = fieldOf(it, "code");
    const name = fieldOf(it, "name");
    if (typeof code !== "string" || typeof name !== "string") continue;
    const list = fieldOf(it, "images");
    const images: unknown[] = Array.isArray(list) ? list : [];
    const main = images.find((i) => fieldOf(i, "code") === "main") ?? images[0];
    const path = fieldOf(main, "path");
    if (typeof path !== "string" || !PATH.test(path)) continue;
    out.push({ colour: `${code.trim()} ${name.trim()}`.slice(0, 120), image: CDN + path });
  }
  return out;
}
