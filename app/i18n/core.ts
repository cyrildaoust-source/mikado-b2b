import { DICTIONARIES } from "#i18n-dictionaries";
export { hasDictionary, loadDictionary } from "#i18n-dictionaries";

export const LANGS = ["fr", "nl", "en"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "fr";

export const LANG_NAMES: Record<Lang, string> = {
  fr: "Français",
  nl: "Nederlands",
  en: "English",
};
export const LANG_SHORT: Record<Lang, string> = { fr: "FR", nl: "NL", en: "EN" };

export const INTL: Record<Lang, string> = { fr: "fr-BE", nl: "nl-BE", en: "en-GB" };
const MONEY_INTL: Record<Lang, string> = { fr: "fr-BE", nl: "nl-BE", en: "en-IE" };

export { DICTIONARIES };

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && (LANGS as readonly string[]).includes(v);
}
export function asLang(v: unknown, fallback: Lang = DEFAULT_LANG): Lang {
  return isLang(v) ? v : fallback;
}

export type Vars = Record<string, string | number>;

export function translateValue(lang: Lang, v: string): string {
  return lang === "fr" ? v : (DICTIONARIES[lang][v] ?? v);
}

function fill(lang: Lang, text: string, vars?: Vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (all, k: string) =>
    k in vars
      ? typeof vars[k] === "string"
        ? translateValue(lang, vars[k] as string)
        : String(vars[k])
      : all,
  );
}

export function translate(lang: Lang, src: string, vars?: Vars): string {
  const text = lang === "fr" ? src : (DICTIONARIES[lang][src] ?? src);
  return fill(lang, text, vars);
}

let screenLang: Lang = DEFAULT_LANG;
export function setScreenLang(lang: Lang) {
  screenLang = lang;
}
export const screenLangNow = () => screenLang;
export const screenIntl = () => INTL[screenLang];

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
export function formatLongDate(lang: Lang, d: string | Date) {
  return new Date(d).toLocaleDateString(INTL[lang], {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: BRUSSELS,
  });
}
export function formatStamp(lang: Lang, d: string | Date) {
  return new Date(d).toLocaleString(INTL[lang], {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: BRUSSELS,
  });
}
export function formatShortDate(lang: Lang, d: string | Date) {
  return new Date(d).toLocaleDateString(INTL[lang], {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: BRUSSELS,
  });
}
export function formatList(lang: Lang, items: readonly string[]) {
  return new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(items);
}

export function langFromAcceptLanguage(header: string | null | undefined): Lang {
  for (const part of (header || "").split(",")) {
    const code = part.split(";")[0].trim().slice(0, 2).toLowerCase();
    if (isLang(code)) return code;
  }
  return DEFAULT_LANG;
}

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
