import {
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { flushSync } from "react-dom";
import { jeton } from "../design/jetons";

/**
 * Gestes au doigt (skill gestures d'Emil Kowalski, 14/12/2026). Tant que le
 * doigt est posé, l'élément suit le doigt sans délai ni courbe ; au lâcher,
 * l'élément part à la vitesse du geste. Les écritures vont directement sur le
 * `transform` de l'élément : aucun rendu React pendant le glissé.
 */

/**
 * Courbes : les jetons de mouvement.css (--mvt-tiroir, la courbe des
 * feuilles iOS ; --mvt-courbe, la sortie rapide). La valeur après la virgule
 * ne sert que si la feuille n'est pas chargée.
 */
export const SHEET_EASE = "var(--mvt-tiroir, cubic-bezier(0.32, 0.72, 0, 1))";
/** Retour rapide quand le geste n'a pas franchi le seuil. */
export const SNAP_BACK = `${jeton("--duree-200ms")} var(--mvt-courbe, cubic-bezier(0.23, 1, 0.32, 1))`;
/** Au-delà d'une butée, l'élément suit le doigt à 20 % : résistance, pas mur. */
export const ELASTIC = 0.2;
/** Un balayage rapide vaut un geste long : 0,5 px/ms, soit 500 px/s. */
export const FLICK = 0.5;
/** Mouvement en dessous duquel un toucher reste un toucher. */
export const SLOP = 8;

export function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/** Position au-delà d'une butée : la part en trop est freinée. */
export function rubberBand(value: number, min: number, max: number, k = ELASTIC) {
  if (value < min) return min + (value - min) * k;
  if (value > max) return max + (value - max) * k;
  return value;
}

/** Vitesse du doigt (px/ms) sur ses 100 dernières millisecondes. */
export function velocityTracker() {
  let samples: { t: number; v: number }[] = [];
  return {
    add(v: number, t = performance.now()) {
      samples.push({ t, v });
      samples = samples.filter((s) => t - s.t <= 100);
    },
    velocity() {
      if (samples.length < 2) return 0;
      const a = samples[0],
        b = samples[samples.length - 1];
      return b.t > a.t ? (b.v - a.v) / (b.t - a.t) : 0;
    },
  };
}

/** Translation actuelle, même au milieu d'une transition. */
export function currentXY(el: HTMLElement) {
  const t = getComputedStyle(el).transform;
  if (!t || t === "none") return { x: 0, y: 0 };
  const m = new DOMMatrixReadOnly(t);
  return { x: m.m41, y: m.m42 };
}
export const currentX = (el: HTMLElement) => currentXY(el).x;

/**
 * Durée du trajet restant à la vitesse du lâcher : un balayage rapide arrive
 * vite, un geste lent se pose doucement. Bornée entre 180 et 500 ms.
 */
export function releaseDuration(distance: number, velocity: number) {
  const v = Math.abs(velocity);
  if (v < 0.05) return 420;
  return Math.min(500, Math.max(180, (Math.abs(distance) / v) * 1.6));
}

/**
 * Rappel à la fin de la transition de `prop` sur `el` lui-même (celles des
 * enfants remontent aussi), ou au plus tard après `ms` si elle n'a pas lieu.
 */
export function afterTransition(el: HTMLElement, prop: string, ms: number, fn: () => void) {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    el.removeEventListener("transitionend", onEnd);
    clearTimeout(timer);
    fn();
  };
  const onEnd = (e: TransitionEvent) => {
    if (e.target === el && e.propertyName === prop) finish();
  };
  el.addEventListener("transitionend", onEnd);
  const timer = setTimeout(finish, ms + 100);
}

/** Pose l'élément en `x`, en suivant le geste (sans transition). */
export function track(el: HTMLElement, x: number) {
  el.style.transition = "none";
  el.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
}

/** Termine le mouvement jusqu'en `x` avec une transition, interruptible. */
export function settle(el: HTMLElement, x: number, transition: string) {
  if (prefersReducedMotion()) {
    el.style.transition = "none";
    el.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
    return;
  }
  el.style.transition = `transform ${transition}`;
  el.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
}

/**
 * Balayage d'une vue à l'autre (photos, diaporama). L'image suit le doigt,
 * résiste au bord quand il n'y a rien après, et la suivante arrive du côté où
 * le doigt la tire, à la vitesse du geste. On peut la rattraper en vol.
 */
export function useSwipePager({
  index,
  count,
  wrap,
  target,
  onStep,
}: {
  index: number;
  count: number;
  /** Après la dernière, la première (photos). Sinon, butée élastique. */
  wrap: boolean;
  /** Élément qui bouge ; il peut changer d'une vue à l'autre. */
  target: () => HTMLElement | null;
  onStep: (step: 1 | -1) => void;
}) {
  const g = useRef<{
    id: number;
    x0: number;
    y0: number;
    base: number;
    offset: number;
    axis: "x" | "y" | null;
    v: ReturnType<typeof velocityTracker>;
  } | null>(null);
  const incoming = useRef<{ from: number; v: number } | null>(null);
  const swiped = useRef(false);

  const canStep = (step: 1 | -1) =>
    count > 1 && (wrap || (step === 1 ? index < count - 1 : index > 0));

  useLayoutEffect(() => {
    const arrive = incoming.current;
    incoming.current = null;
    const el = target();
    if (!el) return;
    if (!arrive) {
      track(el, 0);
      return;
    }
    track(el, arrive.from);
    void el.offsetWidth;
    settle(el, 0, `${releaseDuration(arrive.from, arrive.v)}ms ${SHEET_EASE}`);
  }, [index]);

  const end = (e: ReactPointerEvent, cancel: boolean) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return false;
    g.current = null;
    if (s.axis !== "x") return false;
    swiped.current = true;
    const el = target();
    if (!el) return true;
    const width = el.parentElement?.clientWidth || window.innerWidth;
    const v = s.v.velocity();
    const step: 1 | -1 = s.offset < 0 ? 1 : -1;
    const far = Math.abs(s.offset) > width * 0.35;
    const flick = Math.abs(v) > FLICK && Math.sign(v) === Math.sign(s.offset);
    if (!cancel && (far || flick) && canStep(step)) {
      incoming.current = { from: s.offset + step * width, v };
      onStep(step);
    } else settle(el, 0, SNAP_BACK);
    return true;
  };

  return {
    onPointerDown(e: ReactPointerEvent) {
      if (!e.isPrimary) {
        const el = target();
        if (el && g.current?.axis === "x") settle(el, 0, SNAP_BACK);
        g.current = null;
        return;
      }
      swiped.current = false;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest("button, a, input, textarea, select")) return;
      const v = velocityTracker();
      v.add(0);
      g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, base: 0, offset: 0, axis: null, v };
    },
    onPointerMove(e: ReactPointerEvent) {
      const s = g.current;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x0,
        dy = e.clientY - s.y0;
      if (!s.axis) {
        if (Math.hypot(dx, dy) < SLOP) return;
        s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        // Un simple toucher ou un défilement laisse la photo finir sa course.
        if (s.axis === "x") {
          const el = target();
          s.base = el ? currentX(el) : 0;
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }
      }
      if (s.axis !== "x") return;
      const raw = s.base + dx;
      const min = canStep(1) ? -Infinity : 0,
        max = canStep(-1) ? Infinity : 0;
      s.offset = rubberBand(raw, min, max);
      s.v.add(s.offset - s.base);
      const el = target();
      if (el) track(el, s.offset);
    },
    /** Vrai si le geste était un balayage (le toucher ne compte pas comme clic). */
    onPointerUp: (e: ReactPointerEvent) => end(e, false),
    onPointerCancel: (e: ReactPointerEvent) => end(e, true),
    /** Le clic qui suit un balayage ne ferme rien et n'ouvre rien. */
    onClickCapture(e: ReactMouseEvent) {
      if (!swiped.current) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

/**
 * Tiroir latéral fermé au doigt : il suit le doigt vers le bord d'où il
 * sort, le voile s'éclaircit d'autant, et un balayage rapide suffit. Vers
 * l'intérieur, il résiste. Le sens se lit à l'écran : un panneau collé à
 * gauche se ferme vers la gauche ; un menu pleine largeur n'a pas ce geste.
 */
export function useSwipeToClose({
  panel,
  scrim,
  onClose,
}: {
  panel: () => HTMLElement | null;
  scrim: () => HTMLElement | null;
  onClose: () => void;
}) {
  const g = useRef<{
    id: number;
    x0: number;
    y0: number;
    dir: 1 | -1;
    width: number;
    offset: number;
    axis: "x" | "y" | null;
    v: ReturnType<typeof velocityTracker>;
  } | null>(null);
  const swiped = useRef(false);

  const shade = (offset: number, width: number, transition = "none") => {
    const s = scrim();
    if (!s) return;
    s.style.transition = transition === "none" ? "none" : `opacity ${transition}`;
    s.style.opacity = offset ? String(Math.max(0, 1 - Math.abs(offset) / width)) : "";
  };
  const reset = () => {
    const p = panel(),
      s = scrim();
    for (const el of [p, s]) if (el) el.style.transition = "";
    if (p) p.style.transform = "";
    if (s) s.style.opacity = "";
  };

  return {
    onPointerDown(e: ReactPointerEvent) {
      swiped.current = false;
      if (e.pointerType === "mouse") return;
      const el = panel();
      if (!el) return;
      const r = el.getBoundingClientRect();
      const atLeft = r.left <= 1 && r.right < window.innerWidth - 1;
      const atRight = r.right >= window.innerWidth - 1 && r.left > 1;
      if (!atLeft && !atRight) return;
      const base = currentX(el);
      track(el, base);
      const v = velocityTracker();
      v.add(base);
      g.current = {
        id: e.pointerId,
        x0: e.clientX - base,
        y0: e.clientY,
        dir: atLeft ? -1 : 1,
        width: r.width,
        offset: base,
        axis: null,
        v,
      };
    },
    onPointerMove(e: ReactPointerEvent) {
      const s = g.current;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x0,
        dy = e.clientY - s.y0;
      if (!s.axis) {
        if (Math.hypot(dx - s.offset, dy) < SLOP) return;
        s.axis = Math.abs(dx - s.offset) > Math.abs(dy) ? "x" : "y";
        if (s.axis === "x") e.currentTarget.setPointerCapture?.(e.pointerId);
        else {
          g.current = null;
          return;
        }
      }
      s.offset = s.dir < 0 ? rubberBand(dx, -Infinity, 0) : rubberBand(dx, 0, Infinity);
      s.v.add(s.offset);
      const el = panel();
      if (el) track(el, s.offset);
      shade(s.offset, s.width);
    },
    onPointerUp(e: ReactPointerEvent) {
      const s = g.current;
      g.current = null;
      if (!s || s.id !== e.pointerId || s.axis !== "x") return;
      swiped.current = true;
      const el = panel();
      if (!el) return;
      const v = s.v.velocity();
      const close = Math.abs(s.offset) > s.width * 0.4 || v * s.dir > FLICK;
      if (!close) {
        settle(el, 0, SNAP_BACK);
        shade(0, s.width, SNAP_BACK);
        return;
      }
      // Fermé avant de remettre le panneau en place : il ne réapparaît pas.
      const closeNow = () => {
        flushSync(onClose);
        reset();
      };
      if (prefersReducedMotion()) return closeNow();
      const to = s.dir * s.width;
      const ms = releaseDuration(to - s.offset, v);
      const timing = `${ms}ms ${SHEET_EASE}`;
      settle(el, to, timing);
      shade(to, s.width, timing);
      afterTransition(el, "transform", ms, closeNow);
    },
    onPointerCancel() {
      const s = g.current;
      g.current = null;
      const el = panel();
      if (!s || !el) return;
      settle(el, 0, SNAP_BACK);
      shade(0, s.width, SNAP_BACK);
    },
    /** Le lien sous le doigt à la fin d'un balayage ne s'ouvre pas. */
    onClickCapture(e: ReactMouseEvent) {
      if (!swiped.current) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
