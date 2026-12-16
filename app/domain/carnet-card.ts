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
