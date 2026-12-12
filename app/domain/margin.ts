// Constat 14 : marge de l'architecte, privée (jamais dans le PDF ni chez le
// client). Vente au client HTVA moins achat chez Mikado Deco au prix pro,
// livraison comprise des deux côtés. Les prestations saisies à la main n'ont
// pas de coût connu : elles restent hors du calcul et sont nommées.
import { proBilling, proPrice, publicUnitPrice, isCataloguePrice } from "./pro";
import { expandLine, lineTax, lineTotal, type QuoteState } from "./quote";

export type Margin = { sale: number; cost: number; margin: number; percent: number | null };

const ratio = (margin: number, sale: number) =>
  sale > 0 ? Math.round((margin / sale) * 1000) / 10 : null;

/** Marge d'une ligne du catalogue : son total au client moins son prix pro. */
export function lineMargin(
  l: Parameters<typeof lineTotal>[0] & Parameters<typeof publicUnitPrice>[0] & { qty: number },
  discount: number,
  franchise = false,
): Margin {
  // Bureau en franchise de TVA : il encaisse le prix TVAC et paie la TVA de
  // Mikado Deco sans la récupérer (audit du 12/12/2026).
  const vat = (n: number) => (franchise ? Math.round(n * 1.21) : n);
  const sale = lineTotal(l) + (franchise ? lineTax(l) : 0);
  const cost = vat(proPrice(publicUnitPrice(l) * l.qty, discount));
  return { sale, cost, margin: sale - cost, percent: ratio(sale - cost, sale) };
}

/** Marge du projet sur les produits du catalogue retenus et leur livraison.
 *  Même assiette que la facture pro (proBilling) : lots dépliés, lignes au
 *  prix catalogue seulement. */
export function projectMargin(s: QuoteState, discount: number) {
  const b = proBilling(s, discount);
  const chosen = [
    ...s.groups.flatMap((g) => {
      const l = g.items.find((i) => i.id === g.selected);
      return l ? expandLine(l) : [];
    }),
    ...s.extras.filter(
      (e) =>
        e.selected &&
        (e.chargePercent ?? null) === null &&
        s.groups.some((g) => g.id === e.parent),
    ),
  ];
  const franchise = s.vatFranchise;
  const amount = (l: Parameters<typeof lineTotal>[0]) =>
    lineTotal(l) + (franchise ? lineTax(l) : 0);
  const goods = chosen.filter(isCataloguePrice).reduce((n, l) => n + amount(l), 0);
  // Livraison facturée au client sur ces mêmes produits, au même pourcentage
  // que Mikado Deco sur le prix pro ; celle des lignes hors catalogue reste
  // hors calcul avec elles.
  const fee = s.extras.find((e) => e.deliveryFee && e.selected);
  const delivery = fee ? Math.round((goods * (fee.chargePercent ?? 0)) / 100) : 0;
  const sale = goods + delivery;
  const cost = franchise ? b.gross : b.net;
  // Lignes sans prix catalogue et prestations : vendues, coût inconnu.
  const outside = [
    ...chosen.filter((l) => !isCataloguePrice(l)),
    ...s.extras.filter(
      (e) => e.selected && !e.deliveryFee && !s.groups.some((g) => g.id === e.parent),
    ),
  ];
  return {
    sale,
    cost,
    margin: sale - cost,
    percent: ratio(sale - cost, sale),
    outside: outside.length,
    outsideAmount: outside.reduce((n, l) => n + amount(l), 0),
  };
}

/** Alerte : marge nulle ou négative, ou sous le seuil du bureau. */
export function marginWarning(m: Pick<Margin, "margin" | "percent">, threshold: number | null) {
  if (m.margin <= 0) return m.margin < 0 ? "Marge négative" : "Marge nulle";
  if (threshold !== null && m.percent !== null && m.percent < threshold)
    return `Sous votre seuil de ${threshold} %`;
  return null;
}
