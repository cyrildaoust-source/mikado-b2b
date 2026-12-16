import { useEffect, useRef, useState } from "react";
import { BoardView } from "./BoardView";
import type { Board, BoardItem } from "../../domain/moodboard";
import { useT } from "../../i18n/react";
import useEmblaCarousel from "embla-carousel-react";

export function Presenter({
  slides,
  start,
  resolve,
  onClose,
}: {
  slides: { key: string; title: string; board: Board }[];
  start: number;
  resolve: (src: string, item: BoardItem) => string;
  onClose: (lastKey?: string) => void;
}) {
  const { t: tt } = useT();
  const initial = useRef(Math.min(start, slides.length - 1)).current;
  const [index, setIndex] = useState(initial);
  const [viewport, api] = useEmblaCarousel({
    startIndex: initial,
    breakpoints: { "(prefers-reduced-motion: reduce)": { duration: 0 } },
  });
  const [idle, setIdle] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = slides[index];
  const close = () => onClose(current?.key);
  const go = (step: number) => step > 0 ? api?.scrollNext() : api?.scrollPrev();
  useEffect(() => {
    if (!api) return;
    const select = () => setIndex(api.selectedScrollSnap());
    api.on("select", select).on("reInit", select);
    return () => { api.off("select", select).off("reInit", select); };
  }, [api]);

  useEffect(() => {
    const el = root.current;
    const opener = document.activeElement;
    el?.focus();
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
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  const fullOnce = useRef(false);
  const closeRef = useRef(close);
  closeRef.current = close;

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
      onPointerMove={(e) => { if (e.pointerType === "mouse") setIdle(false); }}
    >
      <div ref={viewport} className="mbe-present-stage" onClick={() => setIdle(v => !v)}>
        <div className="mbe-present-track">
          {slides.map(({key, board}, i) => (
            <div className="mbe-present-slide" key={key} aria-hidden={i !== index}>
              {Math.abs(i - index) <= 1 && <BoardView board={board} resolve={resolve} className="mbe-present-board" />}
            </div>
          ))}
        </div>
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
          <span>{current.title}</span>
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
