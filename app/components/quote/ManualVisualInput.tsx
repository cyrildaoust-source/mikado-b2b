import { ImagePlus, Palette, X } from "lucide-react";
import { useRef, useState } from "react";
import { jeton } from "../../design/jetons";
import { MANUAL_PHOTO_MAX, MANUAL_PHOTO_SIDE, manualPhotoSchema } from "../../domain/manual-fields";
import { useT } from "../../i18n/react";
import { Button } from "../ui/button";
import { ManualVisual } from "./ManualVisual";

const formats = ["image/jpeg", "image/png", "image/webp"];

// Safari ajoute son propre bloc EXIF au JPEG du canvas. Retirer les segments
// APP1 de l'en-tête, sans toucher au profil de couleur ni aux pixels.
function withoutExif(src: string) {
  const [header, data] = src.split(",");
  let bytes = atob(data);
  let offset = 2;

  while (offset + 3 < bytes.length && bytes.charCodeAt(offset) === 0xff) {
    const marker = bytes.charCodeAt(offset + 1);

    if (marker === 0xda) break;
    const length = bytes.charCodeAt(offset + 2) * 256 + bytes.charCodeAt(offset + 3);
    const end = offset + 2 + length;

    if (marker === 0xe1) bytes = bytes.slice(0, offset) + bytes.slice(end);
    else offset = end;
  }

  return `${header},${btoa(bytes)}`;
}

// Toujours réencoder, même les petites photos, pour ne pas conserver les métadonnées EXIF.
async function thumbnail(file: File) {
  const image = await createImageBitmap(file);

  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) return;

    for (let side = MANUAL_PHOTO_SIDE; side >= 128; side *= 0.75) {
      const ratio = Math.min(1, side / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      context.fillStyle = jeton("--couleur-ffffff");
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/jpeg", 0.82);

      if (src.length <= MANUAL_PHOTO_MAX) return manualPhotoSchema.parse(withoutExif(src));
    }
  } finally {
    image.close();
  }
}

export function ManualVisualInput({ photo, color, onPhoto, onColor, onBusy }: {
  photo?: string;
  color?: string;
  onPhoto: (photo?: string) => void;
  onColor: (color?: string) => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function choose(file: File) {
    if (!formats.includes(file.type)) return setError("Choisissez une seule photo au format JPEG, PNG ou WebP.");

    if (file.size > 25_000_000) return setError("La photo est trop lourde. Essayez une autre photo.");
    setError("");
    setBusy(true);
    onBusy(true);

    try {
      const result = await thumbnail(file);

      if (result) onPhoto(result);
      else setError("La photo est trop lourde. Essayez une autre photo.");
    } catch {
      setError("Photo illisible. Essayez une autre photo.");
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-1">
      <div className="flex flex-wrap gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <input ref={input} hidden className="hidden" type="file" accept={formats.join(",")} disabled={busy}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";

              if (file) void choose(file);
            }} />
          <Button type="button" variant="outline" className="min-h-touch min-w-0 shrink px-3" disabled={busy}
            onClick={() => input.current?.click()}>
            {photo
              ? <ManualVisual line={{ manualPhoto: photo }} className="size-7 shrink-0 rounded-sm object-contain" />
              : <ImagePlus aria-hidden="true" />}
            {busy ? t("Préparation…") : photo ? t("Remplacer la photo") : t("Choisir une photo")}
          </Button>
          {photo && (
            <Button type="button" variant="ghost" size="icon" className="size-touch" aria-label={t("Retirer la photo")}
              title={t("Retirer la photo")} disabled={busy} onClick={() => { setError(""); onPhoto(); }}>
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <Button asChild variant="outline" className="relative min-h-touch cursor-pointer px-3 focus-within:ring-2 focus-within:ring-ring">
            <label>
              {color
                ? <ManualVisual line={{ manualColor: color }} className="size-5 rounded-full border border-border" />
                : <Palette aria-hidden="true" />}
              {color ? color.toUpperCase() : t("Teinte")}
              <input type="color" aria-label={t("Teinte")} value={color || jeton("--couleur-6f7d72")}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                onChange={(event) => onColor(event.currentTarget.value)} />
            </label>
          </Button>
          {color && (
            <Button type="button" variant="ghost" size="icon" className="size-touch" aria-label={t("Retirer la teinte")}
              title={t("Retirer la teinte")} onClick={() => onColor()}>
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      {photo && color && <p className="champ-aide">{t("Sur le devis, la photo remplace la pastille de couleur.")}</p>}
      {error && <p className="champ-erreur" role="alert">{t(error)}</p>}
    </div>
  );
}
