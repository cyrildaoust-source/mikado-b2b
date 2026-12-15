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
