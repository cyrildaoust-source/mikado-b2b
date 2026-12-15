/**
 * Traduction de Mikado Pro (13/12/2026) : français, néerlandais (de Belgique)
 * et anglais. Le texte français du code sert de clé : `t("Télécharger le PDF")`
 * affiche ce texte en français, et sa traduction en néerlandais ou en anglais
 * quand le dictionnaire la connaît. Une clé absente retombe sur le français ;
 * `tests/i18n.test.ts` vérifie que toutes les clés du code sont traduites.
 *
 * Les variables s'écrivent entre accolades : `t("Prix garantis jusqu'au {date}",
 * { date })`. Le dictionnaire garde les mêmes noms de variables.
 */
import { DICTIONARIES } from "./dictionaries";
export { hasDictionary, loadDictionary } from "./dictionaries";

export const LANGS = ["fr", "nl", "en"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "fr";

/** Nom de chaque langue dans sa propre langue, pour le sélecteur. */
export const LANG_NAMES: Record<Lang, string> = {
  fr: "Français",
  nl: "Nederlands",
  en: "English",
};
export const LANG_SHORT: Record<Lang, string> = { fr: "FR", nl: "NL", en: "EN" };

/** Locale Intl de chaque langue : dates et nombres à la belge. */
export const INTL: Record<Lang, string> = { fr: "fr-BE", nl: "nl-BE", en: "en-GB" };
/** Montants en euros : « 1 234,50 € », « € 1.234,50 », « €1,234.50 ». */
const MONEY_INTL: Record<Lang, string> = { fr: "fr-BE", nl: "nl-BE", en: "en-IE" };

export { DICTIONARIES };

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && (LANGS as readonly string[]).includes(v);
}
export function asLang(v: unknown, fallback: Lang = DEFAULT_LANG): Lang {
  return isLang(v) ? v : fallback;
}

export type Vars = Record<string, string | number>;

/** Une variable qui est elle-même un texte connu (une constante française) est traduite. */
export function translateValue(lang: Lang, v: string): string {
  return lang === "fr" ? v : (DICTIONARIES[lang][v] ?? v);
}

/**
 * Une valeur qui finit par un point d'abréviation (« 23 nov. ») suivie du
 * point de la phrase donne « 23 nov.. » : le point de la phrase tombe
 * (relecture 3, défaut 9). Les points de suspension restent.
 */
export function dropDoubleDot(value: string, rest: string): string {
  return /[^.]\.$/.test(value) && /^\.(?!\.)/.test(rest) ? rest.slice(1) : rest;
}

function fill(lang: Lang, text: string, vars?: Vars) {
  if (!vars) return text;
  const parts = text.split(/\{(\w+)\}/g);
  let out = parts[0];
  for (let i = 1; i < parts.length; i += 2) {
    const k = parts[i];
    const v =
      k in vars
        ? typeof vars[k] === "string"
          ? translateValue(lang, vars[k] as string)
          : String(vars[k])
        : `{${k}}`;
    out += v + dropDoubleDot(out + v, parts[i + 1]);
  }
  return out;
}

/** Texte français `src` dans la langue `lang`, variables remplies. */
export function translate(lang: Lang, src: string, vars?: Vars): string {
  const text = lang === "fr" ? src : (DICTIONARIES[lang][src] ?? src);
  return fill(lang, text, vars);
}

/** Traducteur lié à une langue, pour le serveur (e-mails, PDF). */
/**
 * Langue de l'écran en cours de rendu (13/12/2026). LangProvider la pose au
 * début de chaque rendu, qui est synchrone (aucun Suspense dans l'outil) : les
 * petites fonctions de date des composants la lisent sans passer la langue
 * partout. Jamais lue par le code serveur hors rendu (e-mails, PDF).
 */
let screenLang: Lang = DEFAULT_LANG;
export function setScreenLang(lang: Lang) {
  screenLang = lang;
}
/** Langue de l'écran en cours de rendu. */
export const screenLangNow = () => screenLang;
/** Locale Intl de l'écran en cours de rendu : « fr-BE », « nl-BE » ou « en-GB ». */
export const screenIntl = () => INTL[screenLang];

/**
 * Délai lu dans le catalogue, en français (« Estimation : 5-7 jours ouvrés »,
 * « 6-8 semaines ») : le préfixe et l'unité traduits, les chiffres gardés.
 */
export function translateLead(lang: Lang, s: string): string {
  if (lang === "fr" || !s) return s;
  let key: string | null = null;
  let x = s;
  for (const [prefix, k] of [
    ["Estimation : ", "Estimation : {x}"],
    ["Délai marque : ", "Délai marque : {x}"],
  ] as const)
    if (s.startsWith(prefix)) {
      key = k;
      x = s.slice(prefix.length);
    }
  const m = /^(\d+(?:\s*(?:-|–|à)\s*\d+)?)\s+(jours? ouvrés?|jours?|semaines?)$/i.exec(x);
  if (m) {
    const n = m[1].replace(/\s*(?:à|–)\s*/, "-");
    const unit = m[2].toLowerCase();
    x = translate(
      lang,
      unit.startsWith("semaine") ? "{n} semaines" : unit.includes("ouvr") ? "{n} jours ouvrés" : "{n} jours",
      { n },
    );
  } else x = translate(lang, x);
  return key ? translate(lang, key, { x }) : x;
}

export function translator(lang: Lang) {
  const t = (src: string, vars?: Vars) => translate(lang, src, vars);
  return Object.assign(t, { lang });
}
export type T = ReturnType<typeof translator>;

/** Le pluriel le plus simple : « 1 produit », « 2 produits ». */
export function plural(n: number, one: string, many: string) {
  return Math.abs(n) === 1 ? one : many;
}

export function formatMoney(lang: Lang, cents: number) {
  return new Intl.NumberFormat(MONEY_INTL[lang], {
    style: "currency",
    currency: "EUR",
  }).format(cents / 100);
}

const BRUSSELS = "Europe/Brussels";
/** « 13 décembre 2026 », « 13 december 2026 », « 13 December 2026 ». */
export function formatLongDate(lang: Lang, d: string | Date) {
  return new Date(d).toLocaleDateString(INTL[lang], {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: BRUSSELS,
  });
}
/** Date et heure longues, heure de Bruxelles. */
export function formatStamp(lang: Lang, d: string | Date) {
  return new Date(d).toLocaleString(INTL[lang], {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: BRUSSELS,
  });
}
/** « 13/12/2026 ». */
export function formatShortDate(lang: Lang, d: string | Date) {
  return new Date(d).toLocaleDateString(INTL[lang], {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: BRUSSELS,
  });
}
/** « a, b et c », « a, b en c », « a, b and c ». */
export function formatList(lang: Lang, items: readonly string[]) {
  return new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(items);
}

/**
 * Langue préférée d'après l'en-tête Accept-Language : la première des trois
 * langues citée ; le français sinon.
 */
export function langFromAcceptLanguage(header: string | null | undefined): Lang {
  for (const part of (header || "").split(",")) {
    const code = part.split(";")[0].trim().slice(0, 2).toLowerCase();
    if (isLang(code)) return code;
  }
  return DEFAULT_LANG;
}

/**
 * Langue d'une page dans `meta` (pas de contexte React) : celle qu'une page
 * impose (docLang), sinon celle du visiteur, lue dans la racine.
 */
export function langOfMatches(
  matches: readonly ({ id?: string; data?: unknown } | undefined)[] | undefined,
): Lang {
  let lang: Lang = DEFAULT_LANG;
  for (const m of matches ?? []) {
    const d = m?.data as { lang?: unknown; docLang?: unknown } | undefined;
    if (m?.id === "root" && isLang(d?.lang)) lang = d.lang;
    if (isLang(d?.docLang)) lang = d.docLang;
  }
  return lang;
}
