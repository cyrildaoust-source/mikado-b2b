import type { Lang } from "../i18n/core";

/** Taux du devis au centième de pour cent. Garder la précision d'un ancien taux plus fin. */
export function remainingPercent(rate: number) {
  const points = Math.round(rate * 100);
  return points / 100 === rate ? (10000 - points) / 100 : 100 - rate;
}

/** Centimes, arrondis au demi-centime supérieur. Scinder le montant avant
 * multiplication pour rester en entiers sûrs, même au plafond du devis. */
export function percentOf(cents: number, rate: number) {
  const points = Math.round(rate * 100);
  if (points / 100 !== rate) return Math.round((cents * rate) / 100);
  return Math.trunc(cents / 10000) * points + Math.round(((cents % 10000) * points) / 10000);
}

export function rateText(rate: number, lang: Lang = "fr") {
  return rate.toLocaleString(lang, { maximumFractionDigits: 2 });
}
