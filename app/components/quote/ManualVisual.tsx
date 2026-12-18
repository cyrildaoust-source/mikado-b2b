import { manualColorSchema, manualPhotoSchema } from "../../domain/manual-fields";
import type { Line } from "../../domain/quote";

type Visual = Pick<Line, "manualPhoto" | "manualColor" | "manualRef">;

// Une image autonome suit le devis figé, y compris à l'impression sans arrière-plans.
function visualSource({ manualPhoto, manualColor }: Visual) {
  if (manualPhoto && manualPhotoSchema.safeParse(manualPhoto).success) return manualPhoto;

  if (!manualColor || !manualColorSchema.safeParse(manualColor).success) return;
  const swatch = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="${manualColor}"/></svg>`;

  return `data:image/svg+xml,${encodeURIComponent(swatch)}`;
}

export function ManualVisual({ line, className }: { line: Visual; className?: string }) {
  const src = visualSource(line);

  return src ? <img className={className} src={src} alt={line.manualRef ?? ""} /> : null;
}
