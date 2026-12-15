/**
 * Onglet atteint au clavier (motif « tabs » de l'ARIA) : flèches gauche et
 * droite en boucle, Début et Fin. null pour une autre touche.
 */
export function tabKeyTarget(key: string, index: number, count: number): number | null {
  if (key === "ArrowRight") return (index + 1) % count;
  if (key === "ArrowLeft") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
