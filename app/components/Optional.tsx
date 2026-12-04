/**
 * Libellé d'un champ facultatif : le nom et la mention « facultatif » restent
 * sur une seule ligne, au-dessus du champ (les libellés sont en colonne).
 */
export function Optional({ children }: { children: string }) {
  return (
    <span className="field-label">
      {children} <span className="field-optional">facultatif</span>
    </span>
  );
}
