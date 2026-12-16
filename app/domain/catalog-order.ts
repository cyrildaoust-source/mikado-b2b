import type { CatalogSort } from "./catalog-query";
import { parseLeadTime } from "./dashboard";

type Card = { minPrice: number; variants: number; leadTime: string | null };

function days(card: Card) {
  const lead = parseLeadTime(card.leadTime?.split(": ").pop());
  return lead?.kind === "days" ? lead.max : Infinity;
}

// Shopify Admin n’accepte pas PRICE dans ProductSortKeys. Le tri s’applique
// à toute la grille chargée, y compris les pages ajoutées précédemment.
export function orderCards<T extends Card>(cards: T[], sort: CatalogSort) {
  if (sort === "prix-asc" || sort === "prix-desc")
    return [...cards].sort((a, b) => (a.minPrice - b.minPrice) * (sort === "prix-desc" ? -1 : 1));
  if (sort === "delai") return [...cards].sort((a, b) => days(a) - days(b));
  if (sort === "finitions") return [...cards].sort((a, b) => b.variants - a.variants);
  return cards;
}
