import { proBilling, proPrice, publicUnitPrice, isCataloguePrice } from "./pro";
import { expandLine, lineTax, lineTotal, type QuoteState } from "./quote";

export type Margin = { sale: number; cost: number; margin: number; percent: number | null };

const ratio = (margin: number, sale: number) =>
  sale > 0 ? Math.round((margin / sale) * 1000) / 10 : null;

export function lineMargin(
  l: Parameters<typeof lineTotal>[0] & Parameters<typeof publicUnitPrice>[0] & { qty: number },
  discount: number,
  franchise = false,
): Margin {
  const vat = (n: number) => (franchise ? Math.round(n * 1.21) : n);
  const sale = lineTotal(l) + (franchise ? lineTax(l) : 0);
  const cost = vat(proPrice(publicUnitPrice(l) * l.qty, discount));
  return { sale, cost, margin: sale - cost, percent: ratio(sale - cost, sale) };
}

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
  const fee = s.extras.find((e) => e.deliveryFee && e.selected);
  const delivery = fee ? Math.round((goods * (fee.chargePercent ?? 0)) / 100) : 0;
  const sale = goods + delivery;
  const cost = franchise ? b.gross : b.net;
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

export function marginWarning(m: Pick<Margin, "margin" | "percent">, threshold: number | null) {
  if (m.margin <= 0) return m.margin < 0 ? "Marge négative" : "Marge nulle";
  if (threshold !== null && m.percent !== null && m.percent < threshold)
    return `Sous votre seuil de ${threshold} %`;
  return null;
}
