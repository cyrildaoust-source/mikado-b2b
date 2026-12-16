export const PAGE_W = 1000;
export const PAGE_H = 1414;
export const TITLE_MAX = 120;

export function displayTitle(title: string, createdAt: Date | string) {
  if (title.trim()) return title.trim();
  const d = new Intl.DateTimeFormat("fr-BE", {
    timeZone: "Europe/Brussels",
    day: "numeric",
    month: "long",
  }).format(new Date(createdAt));
  return `Note du ${d}`;
}

export function updatedLabel(date: Date | string, now: Date) {
  const d = new Date(date);
  const minutes = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const zone = "Europe/Brussels";
  const day = (x: Date) =>
    new Intl.DateTimeFormat("fr-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  if (day(d) === day(now))
    return `aujourd'hui, ${new Intl.DateTimeFormat("fr-BE", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(d)}`;
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return "hier";
  return new Intl.DateTimeFormat("fr-BE", {
    timeZone: zone,
    day: "numeric",
    month: "long",
    year: day(d).slice(0, 4) === day(now).slice(0, 4) ? undefined : "numeric",
  }).format(d);
}

export const PEN_SCALE = 1.6;
export const PEN_THINNING = 0.6;

type Stroke = { pts: number[]; size: number; tool: "pen" | "marker"; pr?: boolean };

// Au doigt, la pression simulée varie avec la vitesse. Prendre le rayon
// nominal du stylo. Au stylet, suivre la pression effectivement mesurée.
export function inkRadius(item: Stroke, pressure: number) {
  if (item.tool === "marker") return item.size / 2;
  if (!item.pr) return item.size * PEN_SCALE / 2;
  return item.size * PEN_SCALE * (0.5 + PEN_THINNING * (pressure - 0.5));
}

export function inkBounds(item: Stroke) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    maxPressure = 0;
  for (let i = 0; i < item.pts.length; i += 3) {
    maxPressure = Math.max(maxPressure, item.pts[i + 2]);
    x0 = Math.min(x0, item.pts[i]);
    y0 = Math.min(y0, item.pts[i + 1]);
    x1 = Math.max(x1, item.pts[i]);
    y1 = Math.max(y1, item.pts[i + 1]);
  }
  const m = inkRadius(item, maxPressure);
  return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
}
