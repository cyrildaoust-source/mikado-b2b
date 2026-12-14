/**
 * Lots (Cyril, 04/12/2026) : plusieurs produits vendus ensemble comme un seul
 * choix du devis, par exemple les deux éléments d'un canapé modulable ou deux
 * lampadaires. Le lot est une ligne du devis dont `parts` liste les produits ;
 * sa quantité et sa remise s'appliquent à chacun. Il se compare à une
 * alternative comme n'importe quel produit. Les commandes et Shopify reçoivent
 * chaque produit du lot comme une ligne à part.
 */
type Lotish = { qty: number; discount?: number; parts?: Part[] };
type Part = { qty: number; discount?: number };

/** Lignes effectives d'un choix : la ligne elle-même, ou les produits du lot
 *  multipliés par la quantité du lot, à la remise du lot. */
export function expandLine<L extends Lotish>(l: L): Omit<L, "parts">[] {
  if (!l.parts?.length) return [l];
  // SAFETY: les produits d'un lot ont les champs d'une ligne, sans parts.
  return (l.parts as unknown as Omit<L, "parts">[]).map((p) => ({
    ...p,
    qty: p.qty * l.qty,
    discount: l.discount,
  }));
}

export const isLot = (l: { parts?: unknown[] }) => Boolean(l.parts?.length);
