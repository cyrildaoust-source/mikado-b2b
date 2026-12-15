import { z } from "zod";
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
  setScreenLang,
  translate,
  translateValue,
  type Lang,
  type Vars,
} from "./core";

const LangContext = createContext<Lang>(DEFAULT_LANG);

/** Langue des composants dessous : celle du bureau, ou celle du client du devis. */
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  // Navigateur : une langue dont le dictionnaire n'est pas encore là (page
  // ouverte sans rechargement dans une autre langue) est chargée, puis
  // l'écran est redessiné. Au premier affichage, entry.client l'a déjà chargée.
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

/**
 * Texte traduit avec des éléments React à la place des variables :
 * `tx("J'accepte les {lien} de {nom}.", { lien: <a>…</a>, nom })`.
 */
const textSchema = z.string();

/** Variable d'un texte riche : un texte connu est traduit, le reste passe tel quel. */
function fillPart(lang: Lang, key: string, vars: Record<string, ReactNode>): ReactNode {
  if (!(key in vars)) return `{${key}}`;
  const v = vars[key];
  const text = textSchema.safeParse(v);
  return text.success ? translateValue(lang, text.data) : v;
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
    longDate: (d: string | Date) => formatLongDate(lang, d),
    stamp: (d: string | Date) => formatStamp(lang, d),
    shortDate: (d: string | Date) => formatShortDate(lang, d),
    list: (items: readonly string[]) => formatList(lang, items),
    /** Statut composé « Envoyé · R2 » : chaque morceau traduit à part. */
    parts: (src: string) => src.split(" · ").map((p) => translate(lang, p)).join(" · "),
  };
}
export type Tools = ReturnType<typeof tools>;

/** `const { t, money } = useT();` */
export function useT(): Tools {
  const lang = useLang();
  // Le dictionnaire arrivé, les outils changent : les composants mémorisés suivent.
  const ready = hasDictionary(lang);
  return useMemo(() => tools(lang), [lang, ready]);
}
