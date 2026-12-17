import { DISPLAY_VAT, withTax } from "./pro";
import { grossUnit, LINE_PRICE_MAX, type Line } from "./quote";

export type ServicePriceField = "net" | "gross";

export function servicePriceMax(field: ServicePriceField, rate = DISPLAY_VAT) {
  return field === "gross" ? withTax(LINE_PRICE_MAX, rate) : LINE_PRICE_MAX;
}

/** Prix unitaires en centimes, avant remise et multiplication par la quantité. */
export function servicePrice(field: ServicePriceField, cents: number, rate = DISPLAY_VAT) {
  const fromGross = field === "gross";
  const net = fromGross ? Math.round(cents / (1 + rate / 100)) : cents;
  const gross = fromGross ? cents : withTax(net, rate);

  // Le devis doit garder le montant saisi. 0,03 € TVAc devient 0,02 € HTVA,
  // qui redonnerait 0,02 € TVAc. Une nouvelle saisie HTVA efface ce TVAc.
  const patch = {
    price: net,
    priceConfirmed: true,
    vatRate: rate,
    serviceGross: fromGross ? gross : undefined,
  } satisfies Partial<Line>;

  return { net, gross, patch };
}

export function serviceUnitGross(line: Line) {
  return grossUnit(line) ?? withTax(line.price, line.taxable ? (line.vatRate ?? 0) : 0);
}
