import { formatMoney, INTL, translate, type Lang } from "../i18n/core";
import { grossUnit, type Line } from "./quote";
import { manualPrice, type ManualUnit } from "./manual-pricing";
import type { PdfPriceMode } from "./quote-prices";

export const saleUnits = {
  m2: "Au m²",
  l: "Au litre",
  roll: "Au rouleau",
  m: "Au mètre",
  h: "À l’heure",
  piece: "À la pièce",
} satisfies Record<ManualUnit, string>;

export function unitLabel(unit: ManualUnit, lang: Lang) {
  return {
    m2: "m²", l: "L", m: "m", h: "h",
    roll: translate(lang, "rouleau"),
    piece: translate(lang, "pièce"),
  }[unit];
}

export const deliveries = {
  included: "Livraison incluse",
  extra: "Livraison en supplément",
  pickup: "Retrait en magasin",
  none: "Sans livraison",
} satisfies Record<NonNullable<Line["manualDelivery"]>, string>;

export function manualCaption(line: Pick<Line, "manualDelivery" | "manualRef">, lang: Lang) {
  return [line.manualRef, line.manualDelivery && translate(lang, deliveries[line.manualDelivery])]
    .filter(Boolean).join(" · ");
}

export function measureLabel(area: NonNullable<Line["areaPricing"]>, lang: Lang) {
  const { hundredths, unit = "m2" } = area;

  const label = hundredths > 100 && unit === "roll" ? translate(lang, "rouleaux")
    : hundredths > 100 && unit === "piece" ? translate(lang, "pièces") : unitLabel(unit, lang);

  return `${(hundredths / 100).toLocaleString(INTL[lang])} ${label}`;
}

// Les premières lignes au m² affichaient la surface seule. Seul un choix
// explicite sur une nouvelle fiche rend aussi le tarif de vente visible.
export function publicMeasure(line: Line, lang: Lang, withPrice = true, mode?: PdfPriceMode) {
  const area = line.areaPricing;

  if (!area || area.show === false) return "";
  const measure = measureLabel(area, lang);

  if (!area.show || !withPrice || line.pendingQuote) return measure;
  const field = grossUnit(line) === null ? "net" : "gross";
  const rate = line.taxable ? line.vatRate ?? 0 : 0;
  const price = manualPrice(field, area.unitCents, rate);
  const tvac = mode ? mode === "tvac" : field === "gross";
  const basis = tvac ? translate(lang, mode ? "TVAC" : "TVAc") : translate(lang, "HTVA");

  return `${measure} × ${formatMoney(lang, tvac ? price.gross : price.net)} ${basis}`;
}
