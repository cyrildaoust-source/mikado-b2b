/**
 * Tendances sur 12 semaines (audit du 14/12/2026, constats 3 et 19) : une
 * valeur par semaine, la dernière finit maintenant. Fonctions pures, sans
 * base ni réseau ; le tracé de la courbe est en SVG maison.
 */

export const TREND_WEEKS = 12;
const WEEK = 7 * 86_400_000;

/** Fin de chaque semaine, de la plus ancienne à maintenant. */
export function weekEnds(now: Date, weeks = TREND_WEEKS): Date[] {
  return Array.from(
    { length: weeks },
    (_, i) => new Date(now.getTime() - (weeks - 1 - i) * WEEK),
  );
}

/** Début de la fenêtre : la fin de la première semaine moins sept jours. */
export const trendStart = (now: Date, weeks = TREND_WEEKS) =>
  new Date(now.getTime() - weeks * WEEK);

/**
 * Flux : somme des valeurs de chaque semaine (date dans ]fin − 7 j, fin]).
 * Une valeur absente compte 1 : le nombre d'événements.
 */
export function sumByWeek(
  items: { at: Date | null; value?: number }[],
  now: Date,
  weeks = TREND_WEEKS,
): number[] {
  const ends = weekEnds(now, weeks);
  const out = ends.map(() => 0);
  for (const it of items) {
    if (!it.at) continue;
    const t = it.at.getTime();
    const i = ends.findIndex((e) => t <= e.getTime() && t > e.getTime() - WEEK);
    if (i >= 0) out[i] += it.value ?? 1;
  }
  return out;
}

/**
 * Stock : à la fin de chaque semaine, la somme des éléments ouverts (début
 * passé, fin absente ou à venir).
 */
export function levelByWeek(
  items: { from: Date | null; to: Date | null; value?: number }[],
  now: Date,
  weeks = TREND_WEEKS,
): number[] {
  return weekEnds(now, weeks).map((e) => {
    const t = e.getTime();
    let n = 0;
    for (const it of items)
      if (it.from && it.from.getTime() <= t && (!it.to || it.to.getTime() > t))
        n += it.value ?? 1;
    return n;
  });
}

/**
 * Points d'une courbe dans une boîte w × h, avec une marge d'un trait en haut
 * et en bas. Toutes les valeurs égales : ligne au milieu.
 */
export function sparkPoints(values: number[], w: number, h: number, pad = 1.5) {
  if (!values.length) return [];
  const max = Math.max(...values);
  const min = Math.min(...values, 0);
  const span = max - min;
  const step = values.length > 1 ? w / (values.length - 1) : 0;
  const round = (n: number) => Math.round(n * 10) / 10;
  return values.map((v, i) => ({
    x: round(i * step),
    y: round(span ? h - pad - ((v - min) / span) * (h - 2 * pad) : h / 2),
  }));
}

/** Premier jour du mois de `now`, à minuit à Bruxelles (approché en UTC+1). */
export function monthStart(now: Date) {
  const local = new Date(now.getTime() + 3_600_000);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 3_600_000,
  );
}
