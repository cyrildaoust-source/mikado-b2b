import { useEffect, useRef, useState } from "react";
import { BoardView } from "./BoardView";
import { JournalTable } from "./JournalDocument";
import type { Board, BoardItem } from "../../domain/moodboard";
import { journalPages, type JournalEntry } from "../../domain/project-journal";
import { useT } from "../../i18n/react";
import useEmblaCarousel from "embla-carousel-react";

export function Presenter({
  slides,
  journal,
  start,
  resolve,
  onClose,
}: {
  slides: { key: string; title: string; board: Board }[];
  journal: JournalEntry[];
  start: number;
  resolve: (src: string, item: BoardItem) => string;
  onClose: (lastKey?: string) => void;
}) {
  const { t: tt } = useT();
  const intro = journalPages(journal).map((entries) => ({
    key: `journal-${entries[0].id}`,
    title: tt("Journal du projet"),
    entries,
  }));
  const pages = [...intro, ...slides];
  const initial = useRef(intro.length ? 0 : Math.min(start, slides.length - 1)).current;
  const [index, setIndex] = useState(initial);
  const [viewport, api] = useEmblaCarousel({
    startIndex: initial,
    breakpoints: { "(prefers-reduced-motion: reduce)": { duration: 0 } },
  });
  const [idle, setIdle] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = pages[index];
  const inJournal = index < intro.length;
  const close = () => onClose(inJournal ? undefined : current?.key);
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
      className={`mbe-present-view${idle && !inJournal ? " idle" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={tt("Présentation, {title}", { title: current.title })}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Tab") {
          const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [tabindex="0"]',
          ));
          const index = controls.findIndex((control) => control === document.activeElement);
          if (index < 0 || (e.shiftKey ? index === 0 : index === controls.length - 1)) {
            e.preventDefault();
            controls.at(e.shiftKey ? -1 : 0)?.focus();
          }
        } else if (e.key === "ArrowRight" || e.key === "PageDown" ||
            (e.key === " " && !(e.target instanceof HTMLButtonElement))) {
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
          {pages.map((page, i) => (
            <div
              className={"entries" in page ? "mbe-present-slide mbe-journal-slide" : "mbe-present-slide"}
              key={page.key}
              aria-hidden={i !== index}
            >
              {Math.abs(i - index) <= 1 && ("entries" in page ? (
                <div className="mbe-journal-frame" tabIndex={i === index ? 0 : -1}>
                  <JournalTable entries={page.entries} />
                </div>
              ) : (
                <BoardView board={page.board} resolve={resolve} className="mbe-present-board" />
              ))}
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
          aria-label={intro.length ? tt("Page précédente") : tt("Pièce précédente")}
        >
          ‹
        </button>
        <span className="mbe-present-title" aria-live="polite">
          <span>{current.title}</span>
          {pages.length > 1 && (
            <span className="mbe-present-count">
              {index + 1} / {pages.length}
            </span>
          )}
        </span>
        <button
          type="button"
          className="mbe-present-nav"
          onClick={() => go(1)}
          disabled={index === pages.length - 1}
          aria-label={intro.length ? tt("Page suivante") : tt("Pièce suivante")}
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
