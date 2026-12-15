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

const KEY = "mikado-selection-v1";

export function readSelection(): Picked[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "[]");
    return Array.isArray(raw)
      ? (raw as Picked[]).filter((p) => p && typeof p.variantId === "string")
      : [];
  } catch {
    return [];
  }
}

export function clearSelection() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Navigation privée : rien à effacer.
  }
}
