/**
 * Dictionnaires dans le navigateur (14/12/2026) : vides au départ, remplis à la
 * demande. entry.client.tsx charge la langue de la page avant d'afficher quoi
 * que ce soit ; une page qui impose une autre langue (proposition d'un client)
 * la charge à son tour (LangProvider). Le français n'a pas de dictionnaire.
 */
import type { Lang } from "./core";

export const DICTIONARIES: Record<Exclude<Lang, "fr">, Record<string, string>> = { nl: {}, en: {} };

const loaded = new Set<Lang>(["fr"]);
const pending = new Map<Lang, Promise<void>>();

export function hasDictionary(lang: Lang) {
  return loaded.has(lang);
}

export function loadDictionary(lang: Lang): Promise<void> {
  if (loaded.has(lang)) return Promise.resolve();
  let p = pending.get(lang);
  if (!p) {
    p = (lang === "nl" ? import("./nl").then((m) => m.nl) : import("./en").then((m) => m.en))
      .then((dict) => {
        // SAFETY: lang vient de la liste des langues traduites, sans le français.
        Object.assign(DICTIONARIES[lang as Exclude<Lang, "fr">], dict);
        loaded.add(lang);
      })
      .finally(() => pending.delete(lang));
    pending.set(lang, p);
  }
  return p;
}
