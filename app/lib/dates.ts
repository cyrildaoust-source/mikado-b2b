/**
 * Formats de date de l'outil, à un seul endroit (relecture du 14/12/2026,
 * défaut 21). Deux formes seulement :
 *
 * - liste : relatif court (« aujourd'hui », « hier », « il y a 3 j »,
 *   « il y a 2 sem. »), puis « 14 déc. » au-delà d'un mois, « 14 déc. 2025 »
 *   une autre année ; jamais l'heure. La date complète va dans l'infobulle
 *   (components/DateListe.tsx) : `dateComplete()`.
 * - fiche : « 14 déc. 2026 » (`dateFiche()`), « 14 déc. 2026, 22:27 » quand
 *   l'heure compte (`dateHeureFiche()`).
 *
 * Fuseau de Bruxelles, langue de l'écran (fr-BE, nl-BE, en-GB).
 */
import { screenIntl } from "../i18n/core";

const TZ = "Europe/Brussels";
const DAY = 86_400_000;

type DateLike = Date | string | number;

/** Une date AAAA-MM-JJ seule se lit à midi : elle ne glisse pas d'un jour. */
export function toDate(v: DateLike): Date {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00Z`);
  return v instanceof Date ? v : new Date(v);
}

const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });
/** Jours de calendrier entre deux dates, à Bruxelles. */
function daysBetween(a: Date, b: Date) {
  const da = Date.parse(ymd.format(a));
  const db = Date.parse(ymd.format(b));
  return Math.round((db - da) / DAY);
}

/** « 14 déc. 2026 » */
export function dateFiche(v: DateLike, locale = screenIntl()): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(toDate(v));
}

/** « 14 déc. 2026, 22:27 » */
export function dateHeureFiche(v: DateLike, locale = screenIntl()): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(toDate(v));
}

/** « lundi 14 décembre 2026 » : l'infobulle d'une date de liste. */
export function dateComplete(v: DateLike, locale = screenIntl()): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(toDate(v));
}

/** Date d'une liste : relatif court, sans heure. */
export function dateListe(v: DateLike, now: Date = new Date(), locale = screenIntl()): string {
  const d = toDate(v);
  const n = daysBetween(d, now);
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  if (n >= 0 && n <= 1) return rel.format(-n, "day");
  if (n < 0 && n >= -1) return rel.format(-n, "day");
  if (n > 1 && n < 14) return rel.format(-n, "day");
  if (n >= 14 && n < 31) return rel.format(-Math.round(n / 7), "week");
  if (n < -1 && n > -14) return rel.format(-n, "day");
  const sameYear =
    new Intl.DateTimeFormat("en", { timeZone: TZ, year: "numeric" }).format(d) ===
    new Intl.DateTimeFormat("en", { timeZone: TZ, year: "numeric" }).format(now);
  return new Intl.DateTimeFormat(locale, {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(d);
}
