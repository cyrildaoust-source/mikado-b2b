import { getStroke } from "perfect-freehand";
import { PEN_SCALE, PEN_THINNING } from "../../domain/carnet-card";
import type { InkItem } from "../../domain/carnet";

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

export function triplets(pts: number[]) {
  const out: number[][] = [];
  for (let i = 0; i + 2 < pts.length; i += 3) out.push([pts[i], pts[i + 1], pts[i + 2]]);
  return out;
}

export function inkPath(item: Pick<InkItem, "tool" | "size" | "pr" | "pts">, last = true) {
  const marker = item.tool === "marker";
  return toPath(
    getStroke(triplets(item.pts), {
      size: marker ? item.size : item.size * PEN_SCALE,
      thinning: marker ? 0 : item.pr ? PEN_THINNING : 0.5,
      smoothing: 0.55,
      streamline: marker ? 0.6 : 0.45,
      simulatePressure: !marker && !item.pr,
      start: { cap: true },
      end: { cap: true },
      last,
    }),
  );
}
