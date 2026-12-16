import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

export const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const ZOOMS = [1, 1.25, 1.5, 2, 2.5];
const READ_ZOOMS = [1, 1.5, 2, 2.5, 3, 4, 5];

type Point = { x: number; y: number };

export type InterruptGesture = (keepInk?: boolean) => void;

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
  const interruptGesture = useRef<InterruptGesture | null>(null);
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
    // Un défilement natif peut déjà avoir envoyé pointercancel. Garder les
    // identifiants tactiles jusqu'au touchend, y compris après le lâcher du stylet.
    const contacts = new Map<number, boolean>();
    const editor = view.parentElement ?? view;
    const overflow = view.style.overflow;
    // Quand le navigateur prend la main pour défiler, seuls les TouchEvent
    // continuent. Leurs identifiants sont distincts des pointerId.
    let nativePan: Map<number, Point> | null = null;
    let pinch: { start: number; zoom: number; anchor: Anchor | null } | null = null;
    let frame = 0;
    const level = () => Number(view.style.getPropertyValue("--zoom")) || 1;

    const paint = () => {
      frame = 0;

      if (!pinch) return;
      const point = span(nativePan ?? touches);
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

      if (nativePan) {
        nativePan.clear();
        view.style.overflow = overflow;
      }

      center.current = anchorAt(view, middle(view));
      setZoom(level());
    };

    const cancelContacts = () => {
      for (const id of contacts.keys()) contacts.set(id, true);
      interruptGesture.current?.();
      interruptGesture.current = null;
    };

    const beginPinch = () => {
      cancelContacts();
      const point = span(nativePan ?? touches);
      pinch = { start: point.distance, zoom: level(), anchor: anchorAt(view, point) };
      view.setAttribute("data-pinching", "");

      if (nativePan) view.style.overflow = "hidden";
    };

    const releasePen = () => {
      if (pen.current === null) return;
      pen.current = null;
      view.style.overflow = overflow;
    };

    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !editor.contains(e.target)) return;

      if (pen.current !== null) {
        e.stopPropagation();

        return;
      }

      if (e.pointerType === "pen") {
        if (!e.target.closest(".cn-sheet-wrap") || e.target.closest("textarea, .cn-sel-bar")) return;
        finish();
        nativePan = null;
        cancelContacts();
        touches.clear();
        pen.current = e.pointerId;
        // Arrêter aussi un défilement déjà lancé par la paume avant le stylet.
        view.style.overflow = "hidden";

        return;
      }

      if (e.pointerType !== "touch") return;

      if (nativePan || touches.size >= 2) {
        e.stopPropagation();

        return;
      }

      // Un contact seul reste libre d'actionner un bouton. Pour le pincement,
      // compter aussi la marge et les commandes, quel que soit l'ordre d'arrivée.
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (touches.size < 2) return;
      e.stopPropagation();
      beginPinch();
    };

    const move = (e: PointerEvent) => {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pinch && !frame) frame = requestAnimationFrame(paint);
    };

    const up = (e: PointerEvent) => {
      if (pen.current !== e.pointerId && !touches.has(e.pointerId) && e.pointerType !== "mouse") return;

      if (e.type === "pointercancel" && e.pointerType === "touch" && !pinch && contacts.size === 1)
        nativePan = new Map();

      if (pen.current === e.pointerId) releasePen();
      finish();
      touches.delete(e.pointerId);
      interruptGesture.current = null;
    };

    // En passant à une autre app, le navigateur peut ne plus envoyer le lâcher.
    const interrupt = () => {
      finish();
      nativePan = null;
      touches.clear();
      releasePen();
      interruptGesture.current?.(true);
      interruptGesture.current = null;
    };

    const visibility = () => {
      if (document.hidden) interrupt();
    };

    const block = (e: TouchEvent) => {
      if (e.type === "touchstart") {
        for (const t of e.changedTouches) contacts.set(t.identifier, pen.current !== null || pinch !== null);

        if (nativePan && !pinch && e.touches.length === 2 && Array.from(e.touches).every((t) => contacts.has(t.identifier))) {
          for (const t of e.touches) nativePan.set(t.identifier, { x: t.clientX, y: t.clientY });
          beginPinch();
        }
      } else if (nativePan && pinch) {
        // Après pointercancel, les déplacements ne sont plus annulables.
        for (const t of e.changedTouches) {
          if (nativePan.has(t.identifier)) nativePan.set(t.identifier, { x: t.clientX, y: t.clientY });
        }

        if (!frame) frame = requestAnimationFrame(paint);
      }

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

    const end = (e: TouchEvent) => {
      for (const t of e.changedTouches) {
        if (nativePan?.has(t.identifier)) finish();

        if (contacts.get(t.identifier) && e.cancelable) e.preventDefault();
        contacts.delete(t.identifier);
      }

      if (!contacts.size) nativePan = null;
    };

    // Compter le premier doigt avant que le menu arrête la propagation à la racine React.
    window.addEventListener("pointerdown", down, true);
    editor.addEventListener("pointermove", move, true);
    editor.addEventListener("pointerup", up, true);
    editor.addEventListener("pointercancel", up, true);
    editor.addEventListener("lostpointercapture", up, true);
    window.addEventListener("blur", interrupt);
    window.addEventListener("pagehide", interrupt);
    document.addEventListener("visibilitychange", visibility);
    editor.addEventListener("touchstart", block, { passive: false });
    editor.addEventListener("touchmove", block, { passive: false });
    editor.addEventListener("touchend", end, { passive: false });
    editor.addEventListener("touchcancel", end);

    return () => {
      cancelAnimationFrame(frame);
      view.removeAttribute("data-pinching");

      if (nativePan && pinch) view.style.overflow = overflow;
      releasePen();
      interruptGesture.current = null;
      window.removeEventListener("pointerdown", down, true);
      editor.removeEventListener("pointermove", move, true);
      editor.removeEventListener("pointerup", up, true);
      editor.removeEventListener("pointercancel", up, true);
      editor.removeEventListener("lostpointercapture", up, true);
      window.removeEventListener("blur", interrupt);
      window.removeEventListener("pagehide", interrupt);
      document.removeEventListener("visibilitychange", visibility);
      editor.removeEventListener("touchstart", block);
      editor.removeEventListener("touchmove", block);
      editor.removeEventListener("touchend", end);
      editor.removeEventListener("touchcancel", end);
    };
  }, [scroller, reading]);

  return {
    zoom, setZoom, interruptGesture,
    smaller: levels.filter((v) => v < zoom).at(-1),
    larger: levels.find((v) => v > zoom),
    step,
  };
}
