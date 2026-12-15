import { useEffect, useRef, useState } from "react";
import { BoardView } from "./BoardView";
import type { Board, BoardItem } from "../../domain/moodboard";
import { useT } from "../../i18n/react";
import { useSwipePager } from "../gestures";

/*
 * Mode Présenter (audit du 09/12/2026) : les planches en diaporama, en plein
 * écran, sans aucune commande d'édition ni information commerciale. Flèches,
 * glisser du doigt ou boutons pour passer d'une pièce à l'autre ; Échap ou
 * « Quitter » pour revenir à l'éditeur. Rien ne peut bouger sur la planche.
 */
export function Presenter({
  slides,
  start,
  resolve,
  onClose,
}: {
  slides: { key: string; title: string; board: Board }[];
  start: number;
  resolve: (src: string, item: BoardItem) => string;
  /** Pièce montrée en dernier : l'éditeur la rouvre. */
  onClose: (lastKey?: string) => void;
}) {
  const { t: tt } = useT();
  const [index, setIndex] = useState(Math.min(start, slides.length - 1));
  const [idle, setIdle] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const tap = useRef<{ x: number; y: number } | null>(null);
  const current = slides[index];
  const close = () => onClose(current?.key);
  const go = (step: number) => setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + step)));
  // La planche suit le doigt et résiste à la première et à la dernière pièce.
  const swipe = useSwipePager({
    index,
    count: slides.length,
    wrap: false,
    target: () => root.current?.querySelector<HTMLElement>(".mbe-present-board") ?? null,
    onStep: go,
  });

  // Plein écran du navigateur quand il est permis (iPad Safari : la vue
  // remplit déjà la fenêtre). Quitter le plein écran referme la présentation.
  useEffect(() => {
    const el = root.current;
    el?.focus();
    // SAFETY: l'élément actif d'une page est un élément HTML ou null.
    const opener = document.activeElement as HTMLElement | null;
    const wasFull = !!document.fullscreenElement;
    if (!wasFull && el?.requestFullscreen) el.requestFullscreen().catch(() => {});
    const onChange = () => {
      if (!document.fullscreenElement && fullOnce.current) closeRef.current();
      if (document.fullscreenElement) fullOnce.current = true;
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      opener?.focus?.({ preventScroll: true });
    };
  }, []);
  const fullOnce = useRef(false);
  const closeRef = useRef(close);
  closeRef.current = close;

  // Commandes discrètes : elles s'effacent après trois secondes sans geste.
  useEffect(() => {
    if (idle) return;
    const t = setTimeout(() => setIdle(true), 3000);
    return () => clearTimeout(t);
  }, [idle, index]);

  if (!current) return null;
  return (
    <div
      ref={root}
      className={`mbe-present-view${idle ? " idle" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={tt("Présentation, {title}", { title: current.title })}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
          e.preventDefault();
          go(1);
        } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
          e.preventDefault();
          go(-1);
        } else if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
        setIdle(false);
      }}
      onPointerDown={(e) => {
        tap.current = { x: e.clientX, y: e.clientY };
        swipe.onPointerDown(e);
      }}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse") setIdle(false);
        swipe.onPointerMove(e);
      }}
      onPointerCancel={swipe.onPointerCancel}
      onClickCapture={swipe.onClickCapture}
      onPointerUp={(e) => {
        const s = tap.current;
        tap.current = null;
        if (swipe.onPointerUp(e) || !s) return;
        // Un toucher sur la planche montre ou cache les commandes.
        if (
          Math.abs(e.clientX - s.x) < 10 &&
          Math.abs(e.clientY - s.y) < 10 &&
          !(e.target instanceof Element && e.target.closest("button"))
        )
          setIdle((v) => !v);
      }}
    >
      <div className="mbe-present-stage">
        <BoardView board={current.board} resolve={resolve} className="mbe-present-board" />
      </div>
      <div className="mbe-present-bar">
        <button
          type="button"
          className="mbe-present-nav"
          onClick={() => go(-1)}
          disabled={index === 0}
          aria-label={tt("Pièce précédente")}
        >
          ‹
        </button>
        <span className="mbe-present-title" aria-live="polite">
          {current.title}
          {slides.length > 1 && (
            <span className="mbe-present-count">
              {index + 1} / {slides.length}
            </span>
          )}
        </span>
        <button
          type="button"
          className="mbe-present-nav"
          onClick={() => go(1)}
          disabled={index === slides.length - 1}
          aria-label={tt("Pièce suivante")}
        >
          ›
        </button>
      </div>
      <button type="button" className="mbe-present-quit" onClick={close}>
        {tt("Quitter")}
      </button>
    </div>
  );
}
