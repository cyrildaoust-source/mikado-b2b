import { sparkPoints } from "../domain/trend";

/**
 * Mini-courbe des 12 dernières semaines (audit du 14/12/2026). Décorative :
 * le chiffre est écrit à côté ; la courbe porte un titre lisible au survol.
 */
export function Sparkline({
  values,
  label,
}: {
  values: number[];
  /** Texte au survol, par exemple « 12 dernières semaines ». */
  label?: string;
}) {
  const w = 100,
    h = 28;
  // Série à zéro : la ligne court au pied de la boîte, pas au milieu, où
  // elle ferait croire à une valeur.
  const empty = values.every((v) => v === 0);
  const pts = sparkPoints(values, w, h).map((p) => (empty ? { ...p, y: h - 1.5 } : p));
  if (pts.length < 2) return null;
  const line = pts.map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {label && <title>{label}</title>}
      <polygon className="sparkline-area" points={`0,${h} ${line} ${w},${h}`} />
      <polyline
        className="sparkline-line"
        points={line}
        fill="none"
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
