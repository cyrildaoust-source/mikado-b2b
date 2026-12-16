import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useState, type CSSProperties } from "react";
import ReactCrop from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Modal } from "../quote/Modal";
import { FULL_CROP, clampCrop, visibleCrop, type Crop } from "../../domain/moodboard";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";

const RATIOS = [
  { label: "Libre", value: 0 },
  { label: "Carré", value: 1 },
  { label: "4:3", value: 4 / 3 },
  { label: "3:4", value: 3 / 4 },
  { label: "16:9", value: 16 / 9 },
] as const;

export function CropDialog({
  src,
  source,
  crop,
  frame,
  onApply,
  onClose,
}: {
  src: string;
  source: number;
  crop?: Crop;
  frame?: number;
  onApply: (c: Crop) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [ratio, setRatio] = useState<number>(frame ?? 0);
  const [c, setC] = useState<Crop>(() => (frame ? visibleCrop(crop, frame, source) : clampCrop(crop || FULL_CROP)));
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

  const whole = c.x < 0.001 && c.y < 0.001 && c.w > 0.999 && c.h > 0.999;
  return (
    <Modal title={t("Recadrer")} onClose={onClose} wide>
      <div className="mbe-crop">
        <div className="mbe-crop-frame">
          <ReactCrop
            className="mbe-crop-area"
            // SAFETY: --r conserve les proportions de l’image dans la fenêtre.
            style={{ aspectRatio: String(source), "--r": source } as CSSProperties}
            crop={{ unit: "%", x: c.x * 100, y: c.y * 100, width: c.w * 100, height: c.h * 100 }}
            aspect={ratio || undefined}
            keepSelection
            minWidth={12}
            minHeight={12}
            onChange={(_, percent) => setC(clampCrop({
              x: percent.x / 100, y: percent.y / 100, w: percent.width / 100, h: percent.height / 100,
            }))}
          >
            <img src={src} alt={t("Recadrer")} draggable={false} />
          </ReactCrop>
        </div>
        {frame ? (
          <p className="muted mbe-crop-note">{t("Choisissez la partie de la photo à montrer.")}</p>
        ) : (
          <ToggleGroup
            type="single"
            aria-label={t("Proportions")}
            className="w-full flex-wrap justify-center"
            spacing={1}
            value={String(ratio)}
            onValueChange={(next) => {
              if (!next) return;
              setRatio(Number(next));
              setC(fit(Number(next)));
            }}
          >
            {RATIOS.map((r) => (
              <ToggleGroupItem key={r.label} value={String(r.value)}>
                {r.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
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
          <Button variant="secondary" type="button" onClick={onClose}>
            {t("Annuler")}
          </Button>
          <Button type="button" onClick={() => onApply(c)}>
            {t("Appliquer")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
