import { createContext, Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  DEFAULT_LANG,
  dropDoubleDot,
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
export function richTranslate(
  lang: Lang,
  src: string,
  vars: Record<string, ReactNode>,
): ReactNode {
  const text = translate(lang, src);
  const parts = text.split(/\{(\w+)\}/g);
  // Dernier texte écrit, pour ne pas doubler le point après « 23 nov. ».
  let last = "";
  return parts.map((p, i) => {
    if (i % 2 === 0) {
      const kept = dropDoubleDot(last, p);
      if (kept) last = kept;
      return kept;
    }
    const v = p in vars ? (typeof vars[p] === "string" ? translateValue(lang, vars[p] as string) : vars[p]) : `{${p}}`;
    // Un nœud vide (false, "", null) ne change pas le dernier texte ; un
    // nœud React compte pour son texte s'il est une chaîne, sinon il l'efface.
    if (typeof v === "string" || typeof v === "number") {
      if (String(v)) last = String(v);
    } else if (v !== null && v !== undefined && v !== false && v !== true) last = textOf(v);
    return <Fragment key={i}>{v}</Fragment>;
  });
}

/** Texte d'un nœud React simple (élément dont les enfants sont du texte). */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node)
    return textOf((node as { props: { children?: ReactNode } }).props.children);
  return "";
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
