import { useEffect, useRef, type ReactNode } from "react";
import { sized } from "./image";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { useSwipePager } from "../gestures";

type Photo = { url: string; alt?: string | null };

/**
 * Photos en grand (Cyril, 04/12/2026) : plein écran, flèches, Échap,
 * balayage au doigt. Le fond clique pour fermer.
 */
export function PhotoViewer({
  images,
  index,
  onIndex,
  onClose,
  title,
  actions,
}: {
  images: Photo[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  title: string;
  /** Boutons en plus de « Fermer » (carnet : télécharger, mood board). */
  actions?: ReactNode;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const count = images.length;
  const go = (d: number) => onIndex((index + d + count) % count);
  // La photo suit le doigt ; la suivante arrive du côté où on la tire.
  const swipe = useSwipePager({
    index,
    count,
    wrap: true,
    target: () => stage.current?.querySelector<HTMLElement>(":scope > img") ?? null,
    onStep: go,
  });

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (count < 2) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const photo = images[index];
  if (!photo) return null;
  return (
    <dialog
      ref={ref}
      className="photo-viewer"
      aria-label={t("Photos de {title}", { title })}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header>
        <span className="photo-viewer-title">{title}</span>
        {count > 1 && (
          <span className="photo-viewer-count">
            {index + 1} / {count}
          </span>
        )}
        {actions && <div className="photo-viewer-actions">{actions}</div>}
        <button type="button" onClick={onClose}>
          {t(LIBELLES.fermer)}
        </button>
      </header>
      <div
        ref={stage}
        className="photo-viewer-stage"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        {...swipe}
      >
        <img
          key={photo.url}
          src={sized(photo.url, 2000)}
          alt={photo.alt || title}
          draggable={false}
        />
        {count > 1 && (
          <>
            <button
              type="button"
              className="photo-viewer-nav prev"
              aria-label={t("Photo précédente")}
              onClick={() => go(-1)}
            >
              <span aria-hidden="true">‹</span>
            </button>
            <button
              type="button"
              className="photo-viewer-nav next"
              aria-label={t("Photo suivante")}
              onClick={() => go(1)}
            >
              <span aria-hidden="true">›</span>
            </button>
          </>
        )}
      </div>
      {count > 1 && (
        <div className="photo-viewer-thumbs">
          {images.map((img, i) => (
            <button
              key={img.url}
              type="button"
              className={i === index ? "active" : ""}
              aria-pressed={i === index}
              aria-label={t("Photo {v1}", { v1: i + 1 })}
              onClick={() => onIndex(i)}
            >
              <img src={sized(img.url, 160)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </dialog>
  );
}
