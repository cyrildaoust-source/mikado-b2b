import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { sized } from "./image";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { useSwipePager } from "../gestures";

type Photo = { url: string; alt?: string | null };

export function PhotoViewer({
  images,
  trigger,
  index,
  preview,
  onIndex,
  onClose,
  title,
  actions,
}: {
  images: Photo[];
  trigger: HTMLButtonElement;
  index: number;
  preview?: string;
  onIndex: (i: number) => void;
  onClose: () => void;
  title: string;
  actions?: ReactNode;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(false);
  const [zoomHeight, setZoomHeight] = useState(0);
  const enlarged = !fit && zoomHeight > 0;
  const count = images.length;
  const go = (d: number) => onIndex((index + d + count) % count);
  // La photo suit le doigt ; la suivante arrive du côté où on la tire.
  const swipe = useSwipePager({
    index,
    count,
    wrap: true,
    target: () => viewport.current?.querySelector("img") ?? null,
    onStep: go,
  });

  useLayoutEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Le bouton de la fiche contient la photo avec 6 % de marge. Prendre
  // toute sa largeur agrandit la photo même sur un écran peu haut.
  useLayoutEffect(() => {
    const box = viewport.current;
    const image = box?.querySelector("img");
    if (!box || !image) return;
    const measure = () => {
      const original = image.naturalWidth ? image : trigger.querySelector("img");
      const ratio = original?.naturalWidth ? Math.min(1, original.naturalHeight / original.naturalWidth) : 1;
      const height = Math.round(Math.min(trigger.clientWidth, box.offsetWidth) * ratio);
      setZoomHeight(height > box.clientHeight ? height : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(trigger);
    observer.observe(box);
    image.addEventListener("load", measure);
    return () => {
      observer.disconnect();
      image.removeEventListener("load", measure);
    };
  }, [trigger, index]);

  useLayoutEffect(() => {
    const box = viewport.current;
    if (box && enlarged) box.scrollTop = (box.scrollHeight - box.clientHeight) / 2;
  }, [enlarged, zoomHeight, index]);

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
        {zoomHeight > 0 && (
          <button type="button" onClick={() => setFit(!fit)}>
            {fit ? t("Zoomer") : t("Dézoomer")}
          </button>
        )}
        <button type="button" onClick={() => ref.current?.close()}>
          {t(LIBELLES.fermer)}
        </button>
      </header>
      <div
        className="photo-viewer-stage"
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
        {...swipe}
      >
        <div
          ref={viewport}
          className="photo-viewer-scroll"
          tabIndex={enlarged ? 0 : undefined}
          role="region"
          aria-label={t("Photos de {title}", { title })}
        >
          <img
            key={photo.url}
            src={full}
            style={{
              backgroundImage: fallback !== full ? `url("${fallback}")` : undefined,
              minHeight: enlarged ? zoomHeight : undefined,
            }}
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
        </div>
      </div>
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
