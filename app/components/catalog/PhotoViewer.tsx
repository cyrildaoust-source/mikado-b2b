import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { sized } from "./image";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { useSwipePager } from "../gestures";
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
  const [fit, setFit] = useState(false);
  const [zoom, setZoom] = useState<{ height: number; top: number }>();
  const activeZoom = fit ? undefined : zoom;
  const count = images.length;
  const photo = images[index];
  const fallback = preview || (photo && sized(photo.url, 160));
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

  // Garder la photo entière si elle gagne déjà au moins la moitié du zoom
  // possible. Sinon, utiliser aussi la marge du bouton et laisser défiler.
  useLayoutEffect(() => {
    const box = viewport.current;
    const image = box?.querySelector("img");
    const sheet = trigger.querySelector("img");
    if (!box || !image || !sheet) return;
    // Tant que la fiche et la HD chargent, la miniature détermine le cadrage.
    const sample = sheet.naturalWidth ? sheet : new Image();
    if (sample !== sheet) sample.src = fallback;
    // L'arrondi des dimensions d'une autre résolution ne doit pas changer
    // le mode de zoom d'une photo déjà visible.
    let ratio: number | undefined;
    const measure = () => {
      const original = sample.naturalWidth ? sample : image;
      if (original.naturalWidth) ratio ??= Math.min(1, original.naturalHeight / original.naturalWidth);
      // Quand la fiche affiche la miniature en fond, son img est masqué.
      const css = getComputedStyle(trigger);
      const contentHeight = trigger.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
      const sheetHeight = contentHeight * (ratio ?? 1);
      const height = Math.round(Math.min(trigger.clientWidth, box.offsetWidth) * (ratio ?? 1));
      const top = (height - box.clientHeight) / 2;
      setZoom(box.clientHeight < (sheetHeight + height) / 2 && top > 0 ? { height, top } : undefined);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(trigger);
    observer.observe(box);
    sample.addEventListener("load", measure);
    image.addEventListener("load", measure);
    return () => {
      observer.disconnect();
      sample.removeEventListener("load", measure);
      image.removeEventListener("load", measure);
    };
  }, [trigger, index, fallback]);

  useLayoutEffect(() => {
    if (viewport.current && activeZoom) viewport.current.scrollTop = activeZoom.top;
  }, [activeZoom?.top, index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (count < 2) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!photo) return null;

  // La photo visible sur la fiche, puis la miniature de chaque autre photo,
  // suivent le même geste que la grande image pendant son chargement.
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
        {zoom && (
          <Button variant="secondary" type="button" onClick={() => setFit(!fit)}>
            {fit ? t("Zoomer") : t("Dézoomer")}
          </Button>
        )}
        <Button variant="secondary" type="button" onClick={() => ref.current?.close()}>
          {t(LIBELLES.fermer)}
        </Button>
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
          tabIndex={activeZoom ? 0 : undefined}
          role="region"
          aria-label={t("Photos de {title}", { title })}
        >
          <img
            key={photo.url}
            src={full}
            style={{
              backgroundImage: fallback !== full ? `url("${fallback}")` : undefined,
              minHeight: activeZoom?.height,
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
