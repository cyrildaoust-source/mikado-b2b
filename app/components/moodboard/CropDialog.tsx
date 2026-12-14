import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { Modal } from "../quote/Modal";
import { FULL_CROP, clampCrop, visibleCrop, type Crop } from "../../domain/moodboard";
import { useT } from "../../i18n/react";

/*
 * Recadrage non destructif (audit du 09/12/2026) : la photo d'origine reste
 * entière, la planche n'en montre que la partie choisie. On peut revenir à
 * la photo entière à tout moment (« Photo entière »).
 */
const RATIOS = [
  { label: "Libre", value: 0 },
  { label: "Carré", value: 1 },
  { label: "4:3", value: 4 / 3 },
  { label: "3:4", value: 3 / 4 },
  { label: "16:9", value: 16 / 9 },
] as const;

type Drag = { mode: "move" | "nw" | "ne" | "sw" | "se"; x: number; y: number; start: Crop; rect: DOMRect };

export function CropDialog({
  src,
  source,
  crop,
  frame,
  onApply,
  onClose,
}: {
  src: string;
  /** Largeur / hauteur de la photo d'origine. */
  source: number;
  crop?: Crop;
  /** Échantillon : le cadre ne change pas, le recadrage garde ses proportions. */
  frame?: number;
  onApply: (c: Crop) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [ratio, setRatio] = useState<number>(frame ?? 0);
  const [c, setC] = useState<Crop>(() => (frame ? visibleCrop(crop, frame, source) : clampCrop(crop || FULL_CROP)));
  const drag = useRef<Drag | null>(null);
  const area = useRef<HTMLDivElement>(null);

  /** Recadrage aux proportions voulues (largeur / hauteur à l'écran), centré. */
  const fit = (r: number, from: Crop = c): Crop => {
    if (!r) return from;
    const cx = from.x + from.w / 2,
      cy = from.y + from.h / 2;
    let w = from.w,
      h = (w * source) / r;
    if (h > 1) {
      h = 1;
      w = (h * r) / source;
    }
    return clampCrop({ x: cx - w / 2, y: cy - h / 2, w, h });
  };

  const down = (e: ReactPointerEvent, mode: Drag["mode"]) => {
    e.stopPropagation();
    e.preventDefault();
    // SAFETY: currentTarget est la zone de recadrage, un élément HTML.
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: c, rect: area.current!.getBoundingClientRect() };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / d.rect.width,
      dy = (e.clientY - d.y) / d.rect.height;
    const s = d.start;
    if (d.mode === "move") {
      setC(clampCrop({ ...s, x: s.x + dx, y: s.y + dy }));
      return;
    }
    const left = d.mode === "nw" || d.mode === "sw",
      top = d.mode === "nw" || d.mode === "ne";
    // Coin opposé fixe.
    const ax = left ? s.x + s.w : s.x,
      ay = top ? s.y + s.h : s.y;
    let w = Math.min(left ? ax : 1 - ax, Math.max(0.05, s.w + (left ? -dx : dx))),
      h = Math.min(top ? ay : 1 - ay, Math.max(0.05, s.h + (top ? -dy : dy)));
    if (ratio) {
      // Proportions imposées : la largeur mène, la hauteur suit (bornée à la photo).
      h = (w * source) / ratio;
      const maxH = top ? ay : 1 - ay;
      if (h > maxH) {
        h = maxH;
        w = (h * ratio) / source;
      }
    }
    setC({ x: left ? ax - w : ax, y: top ? ay - h : ay, w, h });
  };
  const up = () => (drag.current = null);

  const whole = c.x < 0.001 && c.y < 0.001 && c.w > 0.999 && c.h > 0.999;
  return (
    <Modal title={t("Recadrer")} onClose={onClose} wide>
      <div className="mbe-crop">
        <div className="mbe-crop-frame">
          <div
            ref={area}
            className="mbe-crop-area"
            // SAFETY: propriété personnalisée CSS (--r), absente du type CSSProperties.
            style={{ aspectRatio: String(source), "--r": source } as CSSProperties}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            <img src={src} alt="" draggable={false} />
            <div
              className="mbe-crop-box"
              style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}
              onPointerDown={(e) => down(e, "move")}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              role="presentation"
            >
              {(["nw", "ne", "sw", "se"] as const).map((k) => (
                <span
                  key={k}
                  className={`mbe-crop-handle ${k}`}
                  onPointerDown={(e) => down(e, k)}
                  onPointerMove={move}
                  onPointerUp={up}
                  onPointerCancel={up}
                />
              ))}
            </div>
          </div>
        </div>
        {frame ? (
          <p className="muted mbe-crop-note">{t("L'échantillon garde son cadre : choisissez la partie de la photo à montrer.")}</p>
        ) : (
          <div className="mbe-crop-ratios" role="group" aria-label={t("Proportions")}>
            {RATIOS.map((r) => (
              <button
                key={r.label}
                type="button"
                className={ratio === r.value ? "active" : ""}
                aria-pressed={ratio === r.value}
                onClick={() => {
                  setRatio(r.value);
                  setC(fit(r.value));
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
        <div className="mbe-crop-actions">
          <button
            type="button"
            className="text-button mbe-crop-reset"
            disabled={whole && !frame}
            onClick={() => setC(frame ? visibleCrop(FULL_CROP, frame, source) : FULL_CROP)}
          >
            {t("Photo entière")}
          </button>
          <button type="button" onClick={onClose}>
            {t("Annuler")}
          </button>
          <button type="button" className="primary" onClick={() => onApply(c)}>
            {t("Appliquer")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
