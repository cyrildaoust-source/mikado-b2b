import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const ZOOMS = [1, 1.25, 1.5, 2, 2.5];
const READ_ZOOMS = [1, 1.5, 2, 2.5, 3, 4, 5];

type Point = { x: number; y: number };

type Anchor = Point & { sheet: HTMLElement; gapX: number; gapY: number };

function middle(view: HTMLElement) {
  const box = view.getBoundingClientRect();

  return { x: box.left + view.clientWidth / 2, y: box.top + view.clientHeight / 2 };
}

// Mémoriser le point sur le papier. Les marges et les pieds de page ne
// grandissent pas avec les feuilles, donc un ratio de scrollTop dériverait.
function anchorAt(view: HTMLElement, point: Point): Anchor | null {
  const target = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>(".cn-sheet");
  let sheet = target && view.contains(target) ? target : null;

  if (!sheet) {
    // Le milieu peut tomber dans l'espace entre deux pages.
    for (const page of view.querySelectorAll<HTMLElement>(".cn-sheet")) {
      sheet = page;

      if (page.getBoundingClientRect().bottom >= point.y) break;
    }
  }

  if (!sheet) return null;
  const r = sheet.getBoundingClientRect();

  if (!r.width || !r.height) return null;
  const x = Math.min(r.right, Math.max(r.left, point.x));
  const y = Math.min(r.bottom, Math.max(r.top, point.y));

  return {
    sheet,
    x: (x - r.left) / r.width,
    y: (y - r.top) / r.height,
    gapX: point.x - x,
    gapY: point.y - y,
  };
}

function align(view: HTMLElement, anchor: Anchor | null, point: Point) {
  if (!anchor?.sheet.isConnected) return;
  const r = anchor.sheet.getBoundingClientRect();
  view.scrollBy({
    left: r.left + anchor.x * r.width + anchor.gapX - point.x,
    top: r.top + anchor.y * r.height + anchor.gapY - point.y,
    behavior: "instant",
  });
}

function span(touches: Map<number, Point>) {
  const [a, b] = touches.values();

  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

export function useCarnetViewport(scroller: RefObject<HTMLDivElement | null>, reading: boolean, preparing: boolean) {
  const [zoom, setZoom] = useState(1);
  const levels = reading ? READ_ZOOMS : ZOOMS;
  const cancelTouch = useRef<(() => void) | null>(null);
  const center = useRef<Anchor | null>(null);
  const pen = useRef<number | null>(null);

  function step(next: number) {
    const view = scroller.current;

    if (!view || pen.current !== null) return;
    const point = middle(view);
    const anchor = anchorAt(view, point);
    view.style.setProperty("--zoom", String(next));
    align(view, anchor, point);
    center.current = anchorAt(view, point);
    setZoom(next);
  }

  useClientLayoutEffect(() => {
    const view = scroller.current;

    if (!view || preparing) return;
    let width = view.clientWidth;
    let height = view.clientHeight;

    const remember = () => {
      if (view.clientWidth === width && view.clientHeight === height)
        center.current = anchorAt(view, middle(view));
    };

    remember();

    const resize = new ResizeObserver(() => {
      if (view.clientWidth === width && view.clientHeight === height) return;
      width = view.clientWidth;
      height = view.clientHeight;
      // Avec le clavier virtuel, le texte en cours prime sur le centre.
      const active = document.activeElement;

      if (active instanceof HTMLTextAreaElement && view.contains(active))
        active.scrollIntoView({ block: "nearest", inline: "nearest" });
      else align(view, center.current, middle(view));
      remember();
    });

    resize.observe(view);
    view.addEventListener("scroll", remember, { passive: true });

    return () => {
      resize.disconnect();
      view.removeEventListener("scroll", remember);
    };
  }, [scroller, reading, preparing]);

  // Un seul geste pour tout le carnet, même avec un doigt sur chaque page.
  // La capture précède les outils : un second doigt annule le trait provisoire
  // et une main posée pendant l'écriture ne peut pas remplacer le stylet.
  useClientLayoutEffect(() => {
    const view = scroller.current;

    if (!view || reading) return;
    const touches = new Map<number, Point>();
    const editor = view.parentElement ?? view;
    let pinch: { start: number; zoom: number; anchor: Anchor | null } | null = null;
    let frame = 0;
    const level = () => Number(view.style.getPropertyValue("--zoom")) || 1;

    const paint = () => {
      frame = 0;

      if (!pinch) return;
      const point = span(touches);
      const ratio = point.distance / pinch.start;
      const next = Math.min(ZOOMS[ZOOMS.length - 1], Math.max(ZOOMS[0], pinch.zoom * ratio));
      view.style.setProperty("--zoom", String(next));
      align(view, pinch.anchor, point);
    };

    const finish = () => {
      if (!pinch) return;

      if (frame) {
        cancelAnimationFrame(frame);
        paint();
      }

      pinch = null;
      view.removeAttribute("data-pinching");
      center.current = anchorAt(view, middle(view));
      setZoom(level());
    };

    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Element)) return;

      if (pen.current !== null) {
        e.stopPropagation();

        return;
      }

      if (e.pointerType === "pen") {
        if (!e.target.closest(".cn-sheet-wrap") || e.target.closest("textarea, .cn-sel-bar")) return;
        pen.current = e.pointerId;
        finish();
        cancelTouch.current?.();
        cancelTouch.current = null;
        touches.clear();

        return;
      }

      if (e.pointerType !== "touch") return;

      if (touches.size >= 2) {
        e.stopPropagation();

        return;
      }

      // Un contact seul reste libre d'actionner un bouton. Pour le pincement,
      // compter aussi la marge et les commandes, quel que soit l'ordre d'arrivée.
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (touches.size < 2) return;
      e.stopPropagation();
      cancelTouch.current?.();
      cancelTouch.current = null;
      const point = span(touches);
      pinch = { start: point.distance, zoom: level(), anchor: anchorAt(view, point) };
      view.setAttribute("data-pinching", "");
    };

    const move = (e: PointerEvent) => {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pinch && !frame) frame = requestAnimationFrame(paint);
    };

    const up = (e: PointerEvent) => {
      if (pen.current === e.pointerId) pen.current = null;

      if (!touches.has(e.pointerId)) return;
      finish();
      touches.delete(e.pointerId);
      cancelTouch.current = null;
    };

    const block = (e: TouchEvent) => {
      if (!e.cancelable) return;

      // Une paume posée sur les outils ne doit pas actionner un bouton.
      if (pen.current !== null || pinch) {
        e.preventDefault();

        return;
      }

      if (!(e.target instanceof Element) || !e.target.closest(".cn-sheet-wrap")) return;
      // Safari iPadOS peut annoncer le stylet avant son pointerdown.
      // SAFETY: touchType est une propriété optionnelle de Safari.
      const stylus = Array.from(e.touches).some((t) => (t as Touch & { touchType?: string }).touchType === "stylus");

      if (stylus) e.preventDefault();
    };

    editor.addEventListener("pointerdown", down, true);
    editor.addEventListener("pointermove", move, true);
    editor.addEventListener("pointerup", up, true);
    editor.addEventListener("pointercancel", up, true);
    editor.addEventListener("touchstart", block, { passive: false });
    editor.addEventListener("touchmove", block, { passive: false });

    return () => {
      cancelAnimationFrame(frame);
      view.removeAttribute("data-pinching");
      pen.current = null;
      cancelTouch.current = null;
      editor.removeEventListener("pointerdown", down, true);
      editor.removeEventListener("pointermove", move, true);
      editor.removeEventListener("pointerup", up, true);
      editor.removeEventListener("pointercancel", up, true);
      editor.removeEventListener("touchstart", block);
      editor.removeEventListener("touchmove", block);
    };
  }, [scroller, reading]);

  return {
    zoom, setZoom, cancelTouch,
    smaller: levels.filter((v) => v < zoom).at(-1),
    larger: levels.find((v) => v > zoom),
    step,
  };
}
