import type { CatalogSort } from "./catalog-query";
import { parseLeadTime } from "./dashboard";

type Card = { minPrice: number; variants: number; leadTime: string | null };

function value(card: Card, sort: CatalogSort) {
  if (sort === "finitions") return -card.variants;

  if (sort === "delai") {
    const lead = parseLeadTime(card.leadTime?.split(": ").pop());

    return lead?.kind === "days" ? lead.max : Infinity;
  }

  if (!Number.isFinite(card.minPrice)) return Infinity;

  return sort === "prix-desc" ? -card.minPrice : card.minPrice;
}

// Avant la pagination. Une seule lecture du délai par fiche et, à égalité,
// l'ordre initial de pertinence. Les valeurs inconnues viennent en dernier.
export function orderCards<T extends Card>(cards: T[], sort: CatalogSort) {
  if (!sort) return cards;

  return cards
    .map((card) => ({ card, key: value(card, sort) }))
    .sort((a, b) => a.key - b.key)
    .map(({ card }) => card);
}
