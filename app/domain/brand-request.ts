import type { FormValue } from "./form-value";
import type { JsonInput } from "./json-tree";
import { fold } from "./search-fold";

export const BRAND_REQUEST_MAX = 80;
export const BRAND_NOTE_MAX = 300;

export function brandKey(name: string) {
  return fold(name.replace(/&/g, " and ")).replace(/\s+/g, "");
}

export function splitBrands(text: string): string[] {
  return text
    .split(/[,;/\n•·]|\s+(?:et|and|en)\s+/i)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 2 && s.length <= BRAND_REQUEST_MAX);
}

/** Nom de marque saisi par l'architecte, nettoyé ; vide s'il ne vaut rien. */
export function cleanBrand(raw: FormValue | JsonInput) {
  const s = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, BRAND_REQUEST_MAX);
  return brandKey(s) ? s : "";
}
