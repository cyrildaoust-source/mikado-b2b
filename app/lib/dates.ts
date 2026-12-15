/**
 * Formats de date de l'outil, à un seul endroit (relecture du 14/12/2026,
 * défaut 21 ; relecture 2, défaut 12). Trois contextes, `formatDate()` :
 *
 * - liste : relatif sous 7 jours (« aujourd'hui », « hier », « il y a 3 j »),
 *   sinon « 14 déc. », « 14 déc. 2025 » une autre année ; jamais l'heure. La
 *   date complète va dans l'infobulle (components/DateListe.tsx).
 * - fiche : « 14 déc. », l'année seulement si elle diffère (`dateFiche()`).
 * - journal : « 14 déc., 22:27 » (`dateHeureFiche()`), seul avec l'heure.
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

const yearOf = (d: Date) => new Intl.DateTimeFormat("en", { timeZone: TZ, year: "numeric" }).format(d);

/** « 14 déc. » cette année, « 14 déc. 2025 » une autre année. */
export function dateFiche(v: DateLike, locale = screenIntl(), now: Date = new Date()): string {
  const d = toDate(v);
  return new Intl.DateTimeFormat(locale, {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    ...(yearOf(d) === yearOf(now) ? {} : { year: "numeric" }),
  }).format(d);
}

/** « 14 déc., 22:27 » : l'heure, réservée au journal (envois, sauvegardes, retours). */
export function dateHeureFiche(v: DateLike, locale = screenIntl(), now: Date = new Date()): string {
  const d = toDate(v);
  return new Intl.DateTimeFormat(locale, {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    ...(yearOf(d) === yearOf(now) ? {} : { year: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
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

/**
 * Date d'une liste : relative sous 7 jours (« aujourd'hui », « hier »,
 * « il y a 3 j », « dans 2 j »), sinon « 25 nov. », l'année seulement si
 * elle diffère ; jamais l'heure.
 */
export function dateListe(v: DateLike, now: Date = new Date(), locale = screenIntl()): string {
  const d = toDate(v);
  const n = daysBetween(d, now);
  if (Math.abs(n) < 7) {
    const rel = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
    return rel.format(-n, "day");
  }
  return dateFiche(d, locale, now);
}

/**
 * Format unique d'une date selon son contexte (relecture 2, défaut 12) :
 * - « liste » : relatif sous 7 jours, sinon « 25 nov. » ;
 * - « fiche » : « 25 nov. », l'année si elle diffère ;
 * - « journal » : « 25 nov., 14:05 », seul contexte avec l'heure.
 * tests/systeme.test.ts refuse un formatage de date fait à la main dans
 * les écrans.
 */
export function formatDate(
  v: DateLike,
  context: "liste" | "fiche" | "journal" = "fiche",
  opts: { now?: Date; locale?: string } = {},
): string {
  const now = opts.now ?? new Date();
  const locale = opts.locale ?? screenIntl();
  if (context === "liste") return dateListe(v, now, locale);
  if (context === "journal") return dateHeureFiche(v, locale, now);
  return dateFiche(v, locale, now);
}
