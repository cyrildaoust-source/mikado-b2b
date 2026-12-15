import { useEffect, useRef, type ReactNode } from "react";
import { sized } from "./image";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { useSwipePager } from "../gestures";

type Photo = { url: string; alt?: string | null };

export function PhotoViewer({
  images,
  index,
  preview,
  onIndex,
  onClose,
  title,
  actions,
}: {
  images: Photo[];
  index: number;
  preview?: string;
  onIndex: (i: number) => void;
  onClose: () => void;
  title: string;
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

  // La photo visible sur la fiche, puis la miniature de chaque autre photo,
  // suivent le même geste que la grande image pendant son chargement.
  const fallback = preview || sized(photo.url, 160);
  const full = sized(photo.url, 2000);

  return (
    <dialog
      ref={ref}
      className="photo-viewer"
      aria-label={t("Photos de {title}", { title })}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <header>
        <span className="photo-viewer-title">{title}</span>
        {count > 1 && (
          <span className="photo-viewer-count">
            {index + 1} / {count}
          </span>
        )}
        {actions && <div>{actions}</div>}
        <button type="button" onClick={() => ref.current?.close()}>
          {t(LIBELLES.fermer)}
        </button>
      </header>
      <div
        ref={stage}
        className="photo-viewer-stage"
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
        {...swipe}
      >
        <img
          key={photo.url}
          src={full}
          style={fallback !== full ? { backgroundImage: `url("${fallback}")` } : undefined}
          onClick={(e) => {
            // Le cadre occupe toute la scène. Les marges de object-fit: contain
            // restent cliquables pour fermer la visionneuse.
            const img = e.currentTarget;
            if (!img.naturalWidth || !img.naturalHeight) return;
            const r = img.getBoundingClientRect();
            const scale = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
            const x = Math.abs(e.clientX - r.left - r.width / 2);
            const y = Math.abs(e.clientY - r.top - r.height / 2);
            if (x > img.naturalWidth * scale / 2 || y > img.naturalHeight * scale / 2)
              ref.current?.close();
          }}
          onLoad={(e) => e.currentTarget.style.removeProperty("background-image")}
          onError={(e) => {
            const image = e.currentTarget;

            if (image.getAttribute("src") !== fallback) image.src = fallback;
          }}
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
