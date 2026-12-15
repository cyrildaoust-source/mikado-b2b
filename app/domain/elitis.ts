/*
 * Élitis (elitis.fr) : le site lit son catalogue dans l'API Sylius publique
 * de backoffice.elitis.fr. /shop-api/taxons donne les catégories et leurs
 * collections, /shop-api/taxon-products/by-slug/<collection> les coloris.
 * Import voulu par Cyril le 26/11/2026 (« un maximum de tissus »).
 */

import { z } from "zod";
import { listOf, objectOf, textOf, type Json } from "./json-tree";

export const ELITIS_API = "https://backoffice.elitis.fr";
const CDN = "https://d1znk9ex7ihxii.cloudfront.net/media/cache/square_big/";
const PATH = /^[0-9a-f]{2}\/[0-9a-f]{2}\/[\w.-]{1,200}\.(?:jpe?g|png|webp)$/i;
export const ELITIS_IMAGE = /^https:\/\/d1znk9ex7ihxii\.cloudfront\.net\/media\/cache\/square_big\/[0-9a-f]{2}\/[0-9a-f]{2}\/[\w.-]{1,200}\.(?:jpe?g|png|webp)$/i;
export const ELITIS_SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/;

export type ElitisCollection = { category: string; name: string; slug: string };
export type ElitisColour = { colour: string; image: string };

const childSchema = z.object({ name: z.string(), slug: z.string(), enabled: z.json().optional() });
const topSchema = z.object({ name: z.string(), slug: z.json().optional(), children: z.array(z.json()) });

/** Collections des catégories de matières (les accessoires sont laissés de côté). */
export function elitisCollections(tree: Json): ElitisCollection[] {
  const out: ElitisCollection[] = [];
  const seen = new Set<string>();
  for (const rawTop of listOf(tree) ?? []) {
    const top = topSchema.safeParse(rawTop);
    if (!top.success || top.data.slug === "accessoire") continue;
    for (const rawChild of top.data.children) {
      const child = childSchema.safeParse(rawChild);
      if (!child.success || child.data.enabled === false) continue;
      const { name, slug } = child.data;
      if (!ELITIS_SLUG.test(slug) || seen.has(slug)) continue;
      seen.add(slug);
      out.push({ category: top.data.name.trim(), name: name.trim(), slug });
    }
  }
  return out;
}

const itemSchema = z.object({ code: z.string(), name: z.string(), images: z.json().optional() });
const imageSchema = z.object({ code: z.json().optional(), path: z.json().optional() });

/** Coloris d'une page de l'API : référence, nom et photo carrée de l'échantillon. */
export function elitisColours(page: Json): ElitisColour[] {
  const out: ElitisColour[] = [];
  for (const rawItem of listOf(objectOf(page)?.items) ?? []) {
    const item = itemSchema.safeParse(rawItem);
    if (!item.success) continue;
    const images = (listOf(item.data.images) ?? []).flatMap((raw) => {
      const image = imageSchema.safeParse(raw);
      return image.success ? [image.data] : [];
    });
    const main = images.find((i) => i.code === "main") ?? images[0];
    const path = textOf(main?.path);
    if (path === null || !PATH.test(path)) continue;
    out.push({ colour: `${item.data.code.trim()} ${item.data.name.trim()}`.slice(0, 120), image: CDN + path });
  }
  return out;
}
