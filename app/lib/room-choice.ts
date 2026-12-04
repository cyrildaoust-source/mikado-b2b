/**
 * Pièce choisie pour les ajouts depuis le catalogue (Cyril, 04/12/2026 :
 * « on peut choisir le devis mais pas la pièce »). Gardée par devis dans le
 * navigateur : le catalogue et la fiche produit proposent la même pièce.
 */
const key = (quoteId: number) => `mikado-piece-${quoteId}`;

export function readRoom(quoteId: number): string {
  try {
    return window.localStorage.getItem(key(quoteId)) || "";
  } catch {
    return "";
  }
}

export function saveRoom(quoteId: number, sectionId: string) {
  try {
    window.localStorage.setItem(key(quoteId), sectionId);
  } catch {
    // Navigation privée : le choix vaut pour la page seulement.
  }
}
