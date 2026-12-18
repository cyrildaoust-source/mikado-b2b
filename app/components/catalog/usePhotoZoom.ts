import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { SLOP, useSwipePager } from "../gestures";

type Point = { x: number; y: number };

type View = {
  box: HTMLDivElement;
  image: HTMLImageElement;
  ratio: number;
  opening: number;
  minimum: number;
  scale: number;
  // Débattement de chaque axe avant que le navigateur ne redimensionne le cadre.
  range: Point;
  returnY: number;
};

function fraction(value: number, range: number) {
  return range > 0 ? Math.min(1, value / range) : 0.5;
}

// La surface défilable suit la taille réelle de la photo en object-fit: contain.
// Le transform de l'image reste réservé à l'arrivée de la photo suivante.
function resize(view: View, scale: number) {
  const { box, image, opening, ratio } = view;
  const width = Math.round(opening * scale);
  const height = Math.round(opening * scale * ratio);
  view.scale = scale;
  image.style.minWidth = `${width}px`;
  image.style.minHeight = `${height}px`;
  view.range = { x: width - box.clientWidth, y: height - box.clientHeight };
}

function controls(view?: View) {
  return {
    detail: !!view && view.scale > 1,
    fit: !!view && view.scale === view.minimum,
    cropped: !!view && view.minimum < 1,
  };
}

function fingers(a: Point, b: Point) {
  return {
    distance: Math.hypot(a.x - b.x, a.y - b.y),
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
}

export function usePhotoZoom(
  viewport: RefObject<HTMLDivElement>,
  trigger: HTMLButtonElement,
  fallback: string,
  index: number,
  count: number,
  go: (step: number) => void,
) {
  const current = useRef<View>();
  const [buttons, setButtons] = useState(controls());
  const points = useRef(new Map<number, Point>()).current;
  const pinch = useRef<{ distance: number; scale: number; focus: Point }>();
  const drag = useRef<{ start: Point; left: number; top: number; axis?: "pan" | "swipe" }>();
  const moved = useRef(false);

  const swipe = useSwipePager({
    index,
    count,
    wrap: true,
    target: () => viewport.current?.querySelector("img") ?? null,
    onStep: go,
  });

  // L’apparition du bouton « Dézoomer » peut ajouter une ligne au titre.
  // Recentrer dès ce rendu, avant la première image et le ResizeObserver.
  useLayoutEffect(() => {
    const box = viewport.current;
    const image = box?.querySelector("img");
    const sheet = trigger.querySelector("img");

    if (!box || !image || !sheet) return;

    if (current.current?.image !== image) {
      current.current = undefined;
      points.clear();
      drag.current = pinch.current = undefined;
    }

    // Tant que la fiche et la HD chargent, la miniature détermine le cadrage.
    const sample = sheet.naturalWidth ? sheet : new Image();

    if (sample !== sheet) sample.src = fallback;
    let ratio: number | undefined;

    const measure = () => {
      if (!box.clientWidth || !box.clientHeight) return;
      const original = sample.naturalWidth ? sample : image;

      if (original.naturalWidth) ratio ??= original.naturalHeight / original.naturalWidth;
      const r = ratio ?? 1;
      // Même si la fiche ne montre encore que son fond d'attente, on connaît
      // la largeur du sujet, marges et proportions de l'image comprises.
      const css = getComputedStyle(trigger);
      const width = trigger.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const height = trigger.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
      // Une marge d'un point sur les 15 % demandés absorbe les arrondis
      // entre la miniature, la fiche et la HD servies par le CDN.
      const whole = Math.min(box.offsetWidth, box.offsetHeight / r);
      const opening = Math.max(whole, Math.ceil(Math.min(width, height / r) * 1.16));
      const minimum = whole / opening;
      const prev = current.current;

      const view: View = {
        box, image, ratio: r, opening, minimum, scale: 1, range: { x: 0, y: 0 },
        returnY: prev?.returnY ?? 0.5,
      };

      // Si la hauteur a augmenté, le navigateur peut déjà avoir ramené le
      // défilement à sa nouvelle limite. Conserver notamment le bas de la photo.
      const x = fraction(box.scrollLeft, prev?.range.x ?? 0);
      const y = fraction(box.scrollTop, Math.min(prev?.range.y ?? 0, box.scrollHeight - box.clientHeight));
      const fitted = prev && prev.scale < 1 && prev.scale === prev.minimum;
      resize(view, fitted ? minimum : Math.max(minimum, prev?.scale ?? 1));
      box.scrollLeft = view.range.x * (view.scale > 1 ? x : 0.5);
      box.scrollTop = view.range.y * y;
      current.current = view;
      setButtons(controls(view));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(trigger);
    observer.observe(box);
    sample.addEventListener("load", measure);
    image.addEventListener("load", measure);

    // Les événements de pointeur déplacent déjà la photo. Sans annulation
    // explicite du geste natif, Chrome peut absorber le premier appui sur
    // Fermer ou ×1 après un glisser rapide pour arrêter son inertie.
    const preventFling = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };

    box.addEventListener("touchmove", preventFling, { passive: false });

    return () => {
      observer.disconnect();
      sample.removeEventListener("load", measure);
      image.removeEventListener("load", measure);
      box.removeEventListener("touchmove", preventFling);
    };
  }, [trigger, index, fallback, points, buttons.cropped]);

  const zoom = (level: "fit" | 1 | 2) => {
    const view = current.current;

    if (!view) return;
    const { box } = view;

    if (view.scale === 1) view.returnY = fraction(box.scrollTop, view.range.y);
    // Le bouton ×2 agrandit la zone en cours de lecture. ×1 retrouve cette zone.
    const y = (box.scrollTop + box.clientHeight / 2) / Math.max(box.clientHeight, box.scrollHeight);
    resize(view, level === "fit" ? view.minimum : level);
    box.scrollLeft = view.range.x / 2;
    box.scrollTop = level === 2 ? y * box.scrollHeight - box.clientHeight / 2 : view.returnY * view.range.y;
    setButtons(controls(view));
  };

  const end = (e: PointerEvent) => {
    if (!points.delete(e.pointerId)) return;
    drag.current = undefined;

    if (pinch.current && current.current) {
      const { box } = current.current;
      const [start] = points.values();

      if (start) drag.current = { start, left: box.scrollLeft, top: box.scrollTop, axis: "pan" };
      setButtons(controls(current.current));
      pinch.current = undefined;
    }
  };

  return {
    ...buttons,
    zoom,
    gestures: {
      onPointerDown(e: PointerEvent) {
        const view = current.current;

        if (!view || e.button !== 0 || points.size >= 2) return;
        swipe.onPointerDown(e);
        const { box, scale, range } = view;
        const start = { x: e.clientX, y: e.clientY };
        points.set(e.pointerId, start);

        if (points.size === 1) {
          moved.current = false;
          drag.current = { start, left: box.scrollLeft, top: box.scrollTop };

          return;
        }

        // Le second doigt annule le balayage. Le point de l'image entre les
        // doigts doit rester sous leur milieu, même si ce milieu se déplace.
        moved.current = true;
        const [a, b] = points.values();
        const mid = fingers(a, b);
        const rect = box.getBoundingClientRect();

        if (scale === 1) view.returnY = fraction(box.scrollTop, range.y);
        pinch.current = {
          distance: Math.max(mid.distance, 1),
          scale,
          focus: {
            x: mid.x - rect.left + box.scrollLeft + Math.min(0, range.x / 2),
            y: mid.y - rect.top + box.scrollTop + Math.min(0, range.y / 2),
          },
        };
      },
      onPointerMove(e: PointerEvent) {
        const view = current.current;

        if (!view || !points.has(e.pointerId)) return;
        const { box } = view;
        points.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const p = pinch.current;

        if (p) {
          const [a, b] = points.values();
          const mid = fingers(a, b);
          const rect = box.getBoundingClientRect();
          const scale = Math.max(view.minimum, Math.min(4, p.scale * mid.distance / p.distance));
          resize(view, scale);
          box.scrollLeft = scale > 1 ? p.focus.x * scale / p.scale - mid.x + rect.left : view.range.x / 2;
          box.scrollTop = p.focus.y * scale / p.scale - mid.y + rect.top;

          return;
        }

        const d = drag.current;

        if (!d) return;
        const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y;

        if (!d.axis) {
          if (Math.hypot(dx, dy) < SLOP) return;
          d.axis = view.scale <= 1 && count > 1 && Math.abs(dx) > Math.abs(dy) ? "swipe" : "pan";

          if (d.axis === "pan") {
            e.currentTarget.setPointerCapture(e.pointerId);
            moved.current = true;
          }
        }

        if (d.axis === "swipe") return swipe.onPointerMove(e);

        if (view.scale > 1 || count === 1) box.scrollLeft = d.left - dx;
        box.scrollTop = d.top - dy;
      },
      onPointerUp(e: PointerEvent) {
        end(e);
        swipe.onPointerUp(e);
      },
      onPointerCancel(e: PointerEvent) {
        end(e);
        swipe.onPointerCancel(e);
      },
      onClickCapture(e: MouseEvent) {
        if (!moved.current) return swipe.onClickCapture(e);
        e.preventDefault();
        e.stopPropagation();
      },
    },
  };
}
