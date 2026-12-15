import { nl } from "./nl";
import { en } from "./en";
import type { Lang } from "./core";

export const DICTIONARIES: Record<Exclude<Lang, "fr">, Record<string, string>> = { nl, en };

export function hasDictionary(_lang: Lang) {
  return true;
}

export async function loadDictionary(_lang: Lang) {}
