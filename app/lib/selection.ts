import { z } from "zod";
import { decodeJson, listOf } from "../domain/json-tree";
/**
 * Constat 49 : sélection de variantes pour un projet, gardée dans ce
 * navigateur. Chaque entrée fige ce qu'on a vu (photo, référence, dimensions,
 * prix, délai) au moment de l'ajout ; la page Sélection les compare et prépare
 * une demande d'échantillons.
 */
export type Picked = {
  variantId: string;
  productId: string;
  vendor: string;
  title: string;
  finish: string;
  sku: string;
  price: number;
  image: string;
  dimensions: string;
  lead: string;
  addedAt: string;
};

const kept = z.string().catch("");
/** Entrée gardée : l'identifiant de variante est exigé, un autre champ illisible prend sa valeur vide. */
const pickedSchema = z.object({
  variantId: z.string(),
  productId: kept,
  vendor: kept,
  title: kept,
  finish: kept,
  sku: kept,
  price: z.number().catch(0),
  image: kept,
  dimensions: kept,
  lead: kept,
  addedAt: kept,
});

const KEY = "mikado-selection-v1";
export const SELECTION_MAX = 30;

export function readSelection(): Picked[] {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return [];
  }
  return (listOf(decodeJson(raw || "[]")) ?? []).flatMap((x) => {
    const p = pickedSchema.safeParse(x);
    return p.success ? [p.data] : [];
  });
}

/** Rend false si le navigateur refuse l'écriture : l'écran le dit. */
function write(items: Picked[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
    window.dispatchEvent(new Event("mikado-selection"));
    return true;
  } catch {
    return false;
  }
}

export function addPicked(p: Picked) {
  const items = readSelection().filter((x) => x.variantId !== p.variantId);
  if (items.length >= SELECTION_MAX) return false;
  return write([...items, p]);
}

export function removePicked(variantId: string) {
  return write(readSelection().filter((x) => x.variantId !== variantId));
}

export function clearSelection() {
  return write([]);
}
