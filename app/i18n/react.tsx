import { elide } from "./elision";
import { createContext, Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  DEFAULT_LANG,
  formatList,
  formatLongDate,
  formatMoney,
  formatShortDate,
  formatStamp,
  hasDictionary,
  loadDictionary,
  translate,
  translateValue,
  type Lang,
  type Vars,
} from "./core";

const LangContext = createContext(tools(DEFAULT_LANG));

// Une navigation peut découvrir la langue choisie dans un autre onglet.
// Invalider aussi <Meta>, qui traduit le titre hors du contexte React.
export function useDictionary(lang: Lang) {
  const [, redraw] = useState(0);
  const ready = hasDictionary(lang);
  useEffect(() => {
    if (!ready) void loadDictionary(lang).then(() => redraw((n) => n + 1)).catch(() => {});
  }, [lang, ready]);
}

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const ready = hasDictionary(lang);
  const value = useMemo(() => tools(lang), [lang, ready]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): Lang {
  return useContext(LangContext).lang;
}

/**
 * Texte traduit avec des éléments React à la place des variables :
 * `tx("J'accepte les {lien} de {nom}.", { lien: <a>…</a>, nom })`.
 */

/** Variable d'un texte riche : un texte connu est traduit, le reste passe tel quel. */
function fillPart(lang: Lang, key: string, vars: Record<string, ReactNode>): ReactNode {
  if (!(key in vars)) return `{${key}}`;
  const v = vars[key];
  return typeof v === "string" ? translateValue(lang, v) : v;
}

export function richTranslate(
  lang: Lang,
  src: string,
  vars: Record<string, ReactNode>,
): ReactNode {
  const text = lang === "fr" ? elide(translate(lang, src), vars) : translate(lang, src);
  const parts = text.split(/\{(\w+)\}/g);
  return parts.map((p, i) =>
    i % 2 === 0 ? (
      p
    ) : (
      <Fragment key={i}>
        {fillPart(lang, p, vars)}
      </Fragment>
    ),
  );
}

export function tools(lang: Lang) {
  return {
    lang,
    t: (src: string, vars?: Vars) => translate(lang, src, vars),
    tx: (src: string, vars: Record<string, ReactNode>) => richTranslate(lang, src, vars),
    money: (cents: number) => formatMoney(lang, cents),
    signedMoney: (cents: number) => (cents > 0 ? "+" : "") + formatMoney(lang, cents),
    longDate: (d: string | Date) => formatLongDate(lang, d),
    stamp: (d: string | Date) => formatStamp(lang, d),
    shortDate: (d: string | Date) => formatShortDate(lang, d),
    list: (items: readonly string[]) => formatList(lang, items),
    parts: (src: string) => src.split(" · ").map((p) => translate(lang, p)).join(" · "),
  };
}
export type Tools = ReturnType<typeof tools>;

export function useT(): Tools {
  return useContext(LangContext);
}
