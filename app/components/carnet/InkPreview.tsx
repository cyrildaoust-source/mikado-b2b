import { useLayoutEffect, useRef } from "react";
import { jeton } from "../../design/jetons";
import { PAGE_H, PAGE_W, type InkItem, type PageContent } from "../../domain/carnet";

export const DENSE_INK = 400;

const black = jeton("--couleur-000000");
const white = jeton("--couleur-ffffff");
const opacity = Number(jeton("--opacite-0-45"));

// Avec le surligneur, chaque pixel vaut fond × filtre + encre.
// Au départ, le filtre blanc laisse voir la photo et l'encre est noire.
// Le stylo masque le fond et pose sa couleur. Le surligneur teinte les
// deux couches, même si on alterne les outils ou croise plusieurs traits.
function paintStroke(ink: CanvasRenderingContext2D, filter: CanvasRenderingContext2D | null, item: InkItem, path: Path2D) {
  if (filter) {
    const marker = item.tool === "marker";
    ink.globalAlpha = filter.globalAlpha = marker ? opacity : 1;
    ink.globalCompositeOperation = filter.globalCompositeOperation = marker ? "multiply" : "source-over";
    filter.fillStyle = marker ? item.color : black;
    filter.fill(path);
  }

  ink.fillStyle = item.color;
  ink.fill(path);
}

// Pendant un pincement, WebKit retrace sinon des milliers de contours à
// chaque image. Seule l'encre des feuilles visibles a un aperçu, jamais
// utilisé pour la sélection, la gomme, la sauvegarde ou l'export.
export function InkPreview({ items, paths, mixed }: {
  items: PageContent["items"];
  paths: Map<string, SVGPathElement>;
  mixed: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mask = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<PageContent["items"]>([]);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const layer = mask.current;
    const preview = canvas?.parentElement;

    if (!canvas || !preview?.parentElement || typeof Path2D === "undefined") return;

    if (layer && !CSS.supports("mix-blend-mode", "plus-lighter")) return;
    let frame = 0;
    let index = 0;

    const clear = () => {
      cancelAnimationFrame(frame);
      preview.removeAttribute("data-ready");
      canvas.width = 0;

      if (layer) layer.width = 0;
      drawn.current = [];
    };

    const paint = () => {
      const context = canvas.getContext("2d");
      const filter = layer?.getContext("2d") ?? null;

      if (!context || context.isContextLost?.()) return;

      if (layer && (!filter || filter.isContextLost?.())) return;

      if (filter && !index) {
        filter.fillStyle = white;
        filter.fillRect(0, 0, PAGE_W, PAGE_H);
        context.fillStyle = black;
        context.fillRect(0, 0, PAGE_W, PAGE_H);
      }

      const until = performance.now() + 3;

      // Laisser le stylet passer entre deux lots de traits.
      while (index < items.length) {
        const item = items[index++];

        if (item.t !== "ink") continue;
        const d = paths.get(item.id)?.getAttribute("d");

        if (d == null) return;
        paintStroke(context, filter, item, new Path2D(d));

        if (performance.now() >= until) {
          frame = requestAnimationFrame(paint);

          return;
        }
      }

      drawn.current = items;
      preview.setAttribute("data-ready", "");
    };

    // Garder le papier à sa place. L'encre des autres pages ne doit pas
    // être recalculée à chaque mouvement. La préparer un peu avant le bord.
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      preview.toggleAttribute("data-outside", !entry.isIntersecting);

      if (!entry.isIntersecting) return clear();
      const previous = drawn.current;
      // Un nouveau trait n'oblige pas à refaire le dessin entier.
      index = previous.every((item, i) => items[i] === item) ? previous.length : 0;
      drawn.current = [];

      if (!index) {
        canvas.width = PAGE_W;

        if (layer) layer.width = PAGE_W;
      }

      frame = requestAnimationFrame(paint);
    }, { root: preview.closest(".cn-scroller"), rootMargin: jeton("--espace-96") });

    observer.observe(preview.parentElement);
    canvas.addEventListener("contextlost", clear);
    layer?.addEventListener("contextlost", clear);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      preview.removeAttribute("data-outside");
      preview.removeAttribute("data-ready");
      canvas.removeEventListener("contextlost", clear);
      layer?.removeEventListener("contextlost", clear);
    };
  }, [items, paths]);

  return (
    <div className="cn-ink-preview" aria-hidden="true">
      {mixed && <canvas className="cn-ink-filter" ref={mask} width={0} height={PAGE_H} />}
      <canvas ref={ref} width={0} height={PAGE_H} />
    </div>
  );
}
