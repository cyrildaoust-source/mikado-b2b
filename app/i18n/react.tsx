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
  setScreenLang,
  translate,
  translateValue,
  type Lang,
  type Vars,
} from "./core";

const LangContext = createContext<Lang>(DEFAULT_LANG);

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const [, redraw] = useState(0);
  const ready = hasDictionary(lang);
  useEffect(() => {
    if (!ready) void loadDictionary(lang).then(() => redraw((n) => n + 1));
  }, [lang, ready]);
  setScreenLang(lang);
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export function useLang(): Lang {
  return useContext(LangContext);
}

export function richTranslate(
  lang: Lang,
  src: string,
  vars: Record<string, ReactNode>,
): ReactNode {
  const text = translate(lang, src);
  const parts = text.split(/\{(\w+)\}/g);
  return parts.map((p, i) =>
    i % 2 === 0 ? (
      p
    ) : (
      <Fragment key={i}>
        {p in vars
          ? typeof vars[p] === "string"
            ? translateValue(lang, vars[p] as string)
            : vars[p]
          : `{${p}}`}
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
    longDate: (d: string | Date) => formatLongDate(lang, d),
    stamp: (d: string | Date) => formatStamp(lang, d),
    shortDate: (d: string | Date) => formatShortDate(lang, d),
    list: (items: readonly string[]) => formatList(lang, items),
    parts: (src: string) => src.split(" · ").map((p) => translate(lang, p)).join(" · "),
  };
}
export type Tools = ReturnType<typeof tools>;

export function useT(): Tools {
  const lang = useLang();
  const ready = hasDictionary(lang);
  return useMemo(() => tools(lang), [lang, ready]);
}
