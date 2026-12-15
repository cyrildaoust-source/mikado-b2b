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
import { isOneOf } from "../domain/one-of";
import { z } from "zod";
import { elide } from "./elision";
export { hasDictionary, loadDictionary } from "./dictionaries";

export const LANGS = ["fr", "nl", "en"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "fr";

const maybeLang = z.enum(LANGS).optional().catch(undefined);
const textSchema = z.string();
/**
 * Langues que porte la donnée d'une page : `lang` (racine, langue du
 * visiteur) et `docLang` (page qui impose la sienne). Absente ou inconnue :
 * undefined.
 */
export const pageLangs = z.object({ lang: maybeLang, docLang: maybeLang }).catch({});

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

export function isLang(v: string | null | undefined): v is Lang {
  return isOneOf(LANGS, v);
}
export function asLang(v: string | null | undefined, fallback: Lang = DEFAULT_LANG): Lang {
  return isLang(v) ? v : fallback;
}

export type Vars = Record<string, string | number>;

/** Une variable qui est elle-même un texte connu (une constante française) est traduite. */
export function translateValue(lang: Lang, v: string): string {
  return lang === "fr" ? v : (DICTIONARIES[lang][v] ?? v);
}

function fill(lang: Lang, text: string, vars?: Vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (all, k: string) => {
    if (!(k in vars)) return all;
    const v = vars[k];
    const text = textSchema.safeParse(v);
    return text.success ? translateValue(lang, text.data) : String(v);
  });
}

/** Texte français `src` dans la langue `lang`, variables remplies. */
export function translate(lang: Lang, src: string, vars?: Vars): string {
  const text = lang === "fr" ? elide(src, vars) : (DICTIONARIES[lang][src] ?? src);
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
/** Date dans la langue de l'écran, heure de Bruxelles : « 13/12/2026 ». */
export const screenDay = (d: string | Date) =>
  new Date(d).toLocaleDateString(screenIntl(), { timeZone: BRUSSELS });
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
    const { lang: rootLang, docLang } = pageLangs.parse(m?.data);
    if (m?.id === "root" && rootLang) lang = rootLang;
    if (docLang) lang = docLang;
  }
  return lang;
}
