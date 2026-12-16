const KEY = "mikado-selection-v1";

/** Le panier vit en base. Seul un ancien panier local a encore besoin du schéma de reprise. */
export async function readSelection() {
  try {
    const raw = window.localStorage.getItem(KEY);

    if (!raw || raw === "[]") return [];

    const { parseSelection } = await import("./selection-legacy");

    return parseSelection(raw);
  } catch {
    // Stockage inaccessible ou module indisponible : réessayer à la prochaine visite.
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
