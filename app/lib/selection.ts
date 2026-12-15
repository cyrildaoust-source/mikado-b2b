import { z } from "zod";
import { decodeJson, listOf } from "../domain/json-tree";
/**
 * Ancienne sélection gardée dans le navigateur (constat 49). Depuis l'audit
 * du 15/12/2026 (constat 11), le panier d'échantillons vit en base : ce qui
 * reste ici est repris une fois, puis effacé (components/samples/SampleBasket).
 */
export type Picked = {
  variantId: string;
  productId: string;
  vendor: string;
  title: string;
  finish: string;
  sku: string;
  image: string;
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

export function clearSelection() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Navigation privée : rien à effacer.
  }
}
