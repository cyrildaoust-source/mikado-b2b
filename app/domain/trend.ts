export const TREND_WEEKS = 12;
export const DAY = 86_400_000;
export const WEEK = 7 * DAY;

export function weekEnds(now: Date, weeks = TREND_WEEKS, step = WEEK): Date[] {
  return Array.from(
    { length: weeks },
    (_, i) => new Date(now.getTime() - (weeks - 1 - i) * step),
  );
}

export const trendStart = (now: Date, weeks = TREND_WEEKS, step = WEEK) =>
  new Date(now.getTime() - weeks * step);

export function sumByWeek(
  items: { at: Date | null; value?: number }[],
  now: Date,
  weeks = TREND_WEEKS,
  step = WEEK,
): number[] {
  const ends = weekEnds(now, weeks, step);
  const out = ends.map(() => 0);
  for (const it of items) {
    if (!it.at) continue;
    const t = it.at.getTime();
    const i = ends.findIndex((e) => t <= e.getTime() && t > e.getTime() - step);
    if (i >= 0) out[i] += it.value ?? 1;
  }
  return out;
}

export function levelByWeek(
  items: { from: Date | null; to: Date | null; value?: number }[],
  now: Date,
  weeks = TREND_WEEKS,
  step = WEEK,
): number[] {
  return weekEnds(now, weeks, step).map((e) => {
    const t = e.getTime();
    let n = 0;
    for (const it of items)
      if (it.from && it.from.getTime() <= t && (!it.to || it.to.getTime() > t))
        n += it.value ?? 1;
    return n;
  });
}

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

export const KPI_PERIODS = {
  7: { points: 7, step: DAY },
  30: { points: 30, step: DAY },
  90: { points: 13, step: WEEK },
} as const;
export type KpiPeriod = keyof typeof KPI_PERIODS;
export const DEFAULT_KPI_PERIOD: KpiPeriod = 30;

export function readKpiPeriod(raw: string | null | undefined): KpiPeriod {
  const n = Number(raw);
  return n === 7 || n === 30 || n === 90 ? n : DEFAULT_KPI_PERIOD;
}
