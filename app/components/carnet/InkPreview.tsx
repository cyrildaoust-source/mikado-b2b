import { useLayoutEffect, useRef } from "react";
import { jeton } from "../../design/jetons";
import type { InkItem, PageContent } from "../../domain/carnet";
import { PAGE_H, PAGE_W, inkBounds } from "../../domain/carnet-card";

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

// Une gomme peut traverser un surligneur posé sur un autre trait. Repeindre
// uniquement la zone touchée, dans l'ordre initial, préserve ce qui est dessous.
type Area = { left: number; top: number; right: number; bottom: number };

function affected(item: InkItem): Area {
  const box = inkBounds(item);
  // Marge pour le contour à pression variable, les arrondis et l'anticrénelage.
  const pad = item.size * 2 + 2;

  return {
    left: box.x - pad, top: box.y - pad,
    right: box.x + box.w + pad, bottom: box.y + box.h + pad,
  };
}

function overlaps(a: Area, b: Area) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function changes(before: Set<InkItem>, after: Set<InkItem>): Area | null {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };

  function include(item: InkItem) {
    const area = affected(item);
    box.left = Math.min(box.left, area.left);
    box.top = Math.min(box.top, area.top);
    box.right = Math.max(box.right, area.right);
    box.bottom = Math.max(box.bottom, area.bottom);
  }

  for (const item of before) if (!after.has(item)) include(item);

  for (const item of after) if (!before.has(item)) include(item);

  return box.left === Infinity ? null : box;
}

const whole = { left: 0, top: 0, right: PAGE_W, bottom: PAGE_H };

function resetArea(ctx: CanvasRenderingContext2D, box: Area, color?: string) {
  const scale = ctx.canvas.width / PAGE_W;
  const left = Math.floor(box.left * scale);
  const top = Math.floor(box.top * scale);
  const width = Math.ceil(box.right * scale) - left;
  const height = Math.ceil(box.bottom * scale) - top;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();

  if (color) {
    ctx.fillStyle = color;
    ctx.fillRect(left, top, width, height);
  } else ctx.clearRect(left, top, width, height);

  ctx.scale(scale, scale);
}

// Écran uniquement. Les traits vectoriels restent la source de vérité pour
// l'édition et l'export. Le tracé en cours garde sa propre couche SVG.
export function InkPreview({ items, paths, mixed }: {
  items: PageContent["items"];
  paths: Map<string, SVGPathElement>;
  mixed: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const mask = useRef<HTMLCanvasElement>(null);
  const current = useRef(items);

  useLayoutEffect(() => {
    current.current = items;
  }, [items]);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const layer = mask.current;
    const preview = canvas?.parentElement;
    const sheet = preview?.parentElement;
    const page = sheet?.closest(".cn-page");
    const view = page?.closest(".cn-scroller");
    const svg = preview?.nextElementSibling;

    if (!canvas || !preview || !page || !view || !svg || typeof Path2D === "undefined") return;

    if (layer && !CSS.supports("mix-blend-mode", "plus-lighter")) return;
    let frame = 0;
    let nearby = false;
    let drawn: Set<InkItem> | null = null;

    const clear = () => {
      cancelAnimationFrame(frame);
      preview.removeAttribute("data-ready");
      drawn = null;
      canvas.width = 0;

      if (layer) layer.width = 0;
    };

    const update = () => {
      if (!nearby) return;
      cancelAnimationFrame(frame);

      const next = new Set<InkItem>();

      for (const item of current.current) {
        if (item.t === "ink" && !paths.get(item.id)?.hasAttribute("visibility")) next.add(item);
      }

      const box = drawn ? changes(drawn, next) : whole;

      if (!box) return;
      const ctx = canvas.getContext("2d");
      const filter = layer?.getContext("2d") ?? null;

      if (!ctx || ctx.isContextLost?.() || (layer && (!filter || filter.isContextLost?.()))) return clear();

      if (!drawn) {
        // Deux pixels par pixel de l'écran à l'ouverture, avec un plafond
        // pour limiter la mémoire sur les tablettes à haute densité.
        const width = Math.max(PAGE_W, Math.min(1720, view.clientWidth * 2));

        for (const target of layer ? [canvas, layer] : [canvas]) {
          target.width = width;
          target.height = Math.round(width * PAGE_H / PAGE_W);
        }
      }

      resetArea(ctx, box, filter ? black : undefined);

      if (filter) resetArea(filter, box, white);
      const strokes = next.values();

      const paint = () => {
        const until = performance.now() + 4;

        for (const item of strokes) {
          if (drawn && !overlaps(box, affected(item))) continue;
          const d = paths.get(item.id)?.getAttribute("d");

          if (d == null) return clear();
          paintStroke(ctx, filter, item, new Path2D(d));

          if (!drawn && performance.now() >= until) {
            frame = requestAnimationFrame(paint);

            return;
          }
        }

        ctx.restore();
        filter?.restore();
        drawn = next;
        preview.setAttribute("data-ready", "");
      };

      paint();
    };

    // Garder les deux pages adjacentes prêtes, même en paysage quand
    // une seule feuille agrandie couvre plusieurs hauteurs d'écran.
    const visible = new Set<Element>();
    const prepare = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) visible.add(target);
        else visible.delete(target);
      }
      preview.toggleAttribute("data-outside", !visible.has(page));
      if (nearby === (visible.size > 0)) return;
      nearby = visible.size > 0;
      if (nearby) update();
      else clear();
    }, { root: view, rootMargin: jeton("--espace-96") });

    const watchPages = () => {
      prepare.disconnect();
      visible.clear();
      prepare.observe(page);
      if (page.previousElementSibling) prepare.observe(page.previousElementSibling);
      if (page.nextElementSibling) prepare.observe(page.nextElementSibling);
    };
    const pages = new MutationObserver(watchPages);
    pages.observe(view, { childList: true });
    watchPages();

    // Le DOM de la feuille signale à la fois les validations et les coups
    // de gomme provisoires, y compris ceux annulés par un second doigt.
    const edits = new MutationObserver(update);
    edits.observe(svg, { childList: true, subtree: true, attributeFilter: ["visibility", "d", "fill", "class"] });
    canvas.addEventListener("contextlost", clear);
    layer?.addEventListener("contextlost", clear);

    return () => {
      edits.disconnect();
      pages.disconnect();
      prepare.disconnect();
      clear();
      preview.removeAttribute("data-outside");
      canvas.removeEventListener("contextlost", clear);
      layer?.removeEventListener("contextlost", clear);
    };
  }, [paths, mixed]);

  return (
    <div className="cn-ink-preview" aria-hidden="true">
      {mixed && <canvas className="cn-ink-filter" ref={mask} width={0} height={0} />}
      <canvas ref={ref} width={0} height={0} />
    </div>
  );
}
