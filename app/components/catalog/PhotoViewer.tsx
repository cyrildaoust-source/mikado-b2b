import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { sized } from "./image";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { currentX } from "../gestures";
import { usePhotoZoom } from "./usePhotoZoom";
import { Button } from "~/components/ui/button";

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
  const [hd, setHd] = useState<{ url: string; ok: boolean }>();
  const count = images.length;
  const photo = images[index];
  const fallback = preview || (photo && sized(photo.url, 160));
  const go = (d: number) => onIndex((index + d + count) % count);
  useLayoutEffect(() => {
    const d = ref.current;

    if (d && !d.open) d.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const { gestures, zoom, fit, cropped, detail } = usePhotoZoom(viewport, trigger, fallback, index, count, go);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (count < 2 || (detail && e.target === viewport.current)) return;

      if (e.key === "ArrowRight") go(1);

      if (e.key === "ArrowLeft") go(-1);
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  });

  if (!photo) return null;

  // La fiche peut finir de charger pendant ou après la requête HD.
  const full = sized(photo.url, 2000);
  const resolution = hd?.url === full ? hd.ok : undefined;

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
        {cropped && (
          <Button
            variant="secondary"
            type="button"
            title={fit ? t("Zoomer") : t("Photo entière")}
            onClick={() => zoom(fit ? 1 : "fit")}
          >
            {fit ? t("Zoomer") : t("Dézoomer")}
          </Button>
        )}
        <Button
          variant="secondary"
          type="button"
          className="photo-viewer-detail"
          aria-label={`${t("Zoom")} ×${detail ? 1 : 2}`}
          onClick={() => zoom(detail ? 1 : 2)}
        >
          ×{detail ? 1 : 2}
        </Button>
        <Button variant="secondary" type="button" onClick={() => ref.current?.close()}>
          {t(LIBELLES.fermer)}
        </Button>
      </header>
      <div
        className="photo-viewer-stage"
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
        {...gestures}
      >
        <div
          ref={viewport}
          className="photo-viewer-scroll"
          data-detail={detail || undefined}
          tabIndex={detail || (cropped && !fit) ? 0 : undefined}
          role="region"
          aria-label={t("Photos de {title}", { title })}
        >
          <img
            key={photo.url}
            src={resolution === false ? fallback : full}
            style={{
              backgroundImage: resolution === undefined && fallback !== full ? `url("${fallback}")` : undefined,
            }}
            onClick={(e) => {
              // Le cadre occupe toute la scène. Les marges de object-fit: contain
              // restent cliquables pour fermer la visionneuse.
              const img = e.currentTarget;

              // Pendant le balayage, un appui au centre peut tomber juste
              // devant le bord de la photo qui arrive. Ce bord est temporaire.
              if (!img.naturalWidth || !img.naturalHeight || currentX(img)) return;
              const r = img.getBoundingClientRect();
              const scale = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
              const x = Math.abs(e.clientX - r.left - r.width / 2);
              const y = Math.abs(e.clientY - r.top - r.height / 2);

              if (x > img.naturalWidth * scale / 2 || y > img.naturalHeight * scale / 2)
                ref.current?.close();
            }}
            onLoad={() => { if (resolution === undefined) setHd({ url: full, ok: true }); }}
            onError={() => { if (resolution === undefined) setHd({ url: full, ok: false }); }}
            alt={photo.alt || title}
            draggable={false}
          />
        </div>
      </div>
      {count > 1 && (
        <>
          <Button
            variant="secondary"
            size="icon"
            type="button"
            className="photo-viewer-nav prev"
            aria-label={t("Photo précédente")}
            onClick={() => go(-1)}
          >
            <span aria-hidden="true">‹</span>
          </Button>
          <Button
            variant="secondary"
            size="icon"
            type="button"
            className="photo-viewer-nav next"
            aria-label={t("Photo suivante")}
            onClick={() => go(1)}
          >
            <span aria-hidden="true">›</span>
          </Button>
        </>
      )}
      {count > 1 && (
        <ToggleGroup
          type="single"
          className="photo-viewer-thumbs min-w-0 justify-start"
          spacing={2}
          value={String(index)}
          aria-label={t("Photos de {title}", { title })}
          onValueChange={(next) => { if (next) onIndex(Number(next)); }}
        >
          {images.map((img, i) => (
            <ToggleGroupItem
              key={img.url}
              value={String(i)}
              className="size-14 overflow-hidden p-1 first:ml-auto last:mr-auto data-[state=off]:opacity-70 hover:opacity-100"
              aria-label={t("Photo {v1}", { v1: i + 1 })}
            >
              <img src={sized(img.url, 160)} alt="" loading="lazy" />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}
    </dialog>
  );
}
