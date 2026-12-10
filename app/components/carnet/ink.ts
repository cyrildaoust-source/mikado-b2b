import { getStroke } from "perfect-freehand";
import type { InkItem } from "../../domain/carnet";

/** Contour d'un trait (perfect-freehand) en chemin SVG. */
function toPath(outline: number[][]) {
  if (outline.length < 2) return "";
  const r = (v: number) => Math.round(v * 10) / 10;
  let d = `M${r(outline[0][0])} ${r(outline[0][1])}Q`;
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    d += `${r(x0)} ${r(y0)} ${r((x0 + x1) / 2)} ${r((y0 + y1) / 2)} `;
  }
  return d + "Z";
}

/** Points [x, y, pression] d'un trait. */
export function triplets(pts: number[]) {
  const out: number[][] = [];
  for (let i = 0; i + 2 < pts.length; i += 3) out.push([pts[i], pts[i + 1], pts[i + 2]]);
  return out;
}

/**
 * Chemin d'un trait. Le stylo suit la pression du stylet (ou la vitesse au
 * doigt et à la souris) ; le surligneur garde une largeur égale.
 */
export function inkPath(item: Pick<InkItem, "tool" | "size" | "pr" | "pts">, last = true) {
  const marker = item.tool === "marker";
  return toPath(
    getStroke(triplets(item.pts), {
      size: marker ? item.size : item.size * 1.6,
      thinning: marker ? 0 : item.pr ? 0.6 : 0.5,
      smoothing: 0.55,
      streamline: marker ? 0.6 : 0.45,
      simulatePressure: !marker && !item.pr,
      start: { cap: true },
      end: { cap: true },
      last,
    }),
  );
}
