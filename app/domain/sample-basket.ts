/**
 * Panier d'échantillons (audit architecte, constat 11, 15/12/2026) : un clic
 * sur « Échantillon » met la finition de côté, en base ; le panier part en
 * une demande après récapitulatif. Fonctions pures, sans base ni réseau.
 */
import { parseSampleItems, SAMPLE_ITEMS_MAX, type SampleItemInput } from "./samples";
import type { JsonInput } from "./json-tree";

export const BASKET_MAX = SAMPLE_ITEMS_MAX;

/** Une finition envoyée par la fiche, relue comme celles d'une demande. */
export function parseBasketItem(raw: JsonInput): SampleItemInput | null {
  return parseSampleItems([raw])[0] ?? null;
}

/**
 * Finitions à ajouter au panier : celles qui n'y sont pas encore, dans
 * l'ordre reçu, tant que le panier n'est pas plein. Sert à l'ajout d'une
 * finition comme à la reprise de l'ancienne sélection du navigateur.
 */
export function basketAdditions(
  current: { variantId: string }[],
  incoming: SampleItemInput[],
  max = BASKET_MAX,
): SampleItemInput[] {
  const known = new Set(current.map((i) => i.variantId));
  const room = Math.max(0, max - known.size);
  const out: SampleItemInput[] = [];
  for (const item of incoming) {
    if (out.length >= room) break;
    if (known.has(item.variantId)) continue;
    known.add(item.variantId);
    out.push(item);
  }
  return out;
}

export type BasketAddResult = "added" | "already" | "full" | "invalid";

/** Ce que devient l'ajout d'une finition, avant d'écrire. */
export function basketAddResult(
  current: { variantId: string }[],
  item: SampleItemInput | null,
  max = BASKET_MAX,
): BasketAddResult {
  if (!item) return "invalid";
  if (current.some((i) => i.variantId === item.variantId)) return "already";
  return current.length >= max ? "full" : "added";
}
