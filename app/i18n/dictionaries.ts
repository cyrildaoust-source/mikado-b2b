/**
 * Dictionnaires néerlandais et anglais, côté serveur (rendu, e-mails, PDF) et
 * pour les tests : tous deux chargés d'emblée.
 *
 * Le navigateur reçoit à la place `dictionaries.browser.ts` (vite.config.ts) :
 * les 320 Ko de traductions ne partent plus avec chaque page, seule la langue
 * de l'écran est téléchargée, et rien pour le français (14/12/2026).
 */
import { nl } from "./nl";
import { en } from "./en";
import type { Lang } from "./core";

export const DICTIONARIES: Record<Exclude<Lang, "fr">, Record<string, string>> = { nl, en };

export function hasDictionary(_lang: Lang) {
  return true;
}

export async function loadDictionary(_lang: Lang) {}
