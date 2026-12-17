import { Camera, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { roomPicture } from "../../domain/room-cover";
import { useT } from "../../i18n/react";
import { shownError, type Shown } from "../../lib/browser-error";
import { KeyedError } from "../../lib/keyed-error";
import { ProjectPreview } from "../ProjectPreview";
import { Button } from "../ui/button";
import { Modal } from "../ui/LazyDialogs";

export function RoomCover({ section, scenes, quoteId, cover }: {
  section: Parameters<typeof roomPicture>[0];
  scenes: Record<string, string>;
  quoteId: number;
  cover?: string;
}) {
  const { scene, images } = roomPicture(section, scenes);
  return (
    <ProjectPreview images={images} scene={scene}
      custom={cover && `/app/quotes/${quoteId}/moodboard/image/${encodeURIComponent(cover)}`} />
  );
}

export function RoomPhotoButton({ title, quoteId, custom, disabled, onChange }: {
  title: string;
  quoteId: number;
  custom: boolean;
  disabled: boolean;
  onChange: (id?: string) => void;
}) {
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<Shown | null>(null);
  const label = t("Photo de la pièce « {title} »", { title });

  async function upload(file: File) {
    setSending(true);
    setError(null);
    try {
      const { shrink } = await import("../../lib/shrink");
      const data = new FormData();
      data.set("intent", "upload");
      data.set("file", await shrink(file));
      const response = await fetch(`/app/quotes/${quoteId}/moodboard/api`, { method: "POST", body: data });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.upload?.id) throw new KeyedError(result.error || "Envoi impossible.", result.vars);
      onChange(result.upload.id);
      setOpen(false);
    } catch (cause) {
      setError(shownError(cause, "Photo illisible."));
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Button type="button" className="room-camera" size="icon" variant="outline" aria-label={label}
        title={label} disabled={disabled} onClick={() => { setError(null); setOpen(true); }}>
        <Camera size={16} aria-hidden="true" />
      </Button>
      {open && (
        <Modal title={label} onClose={() => { if (!sending) setOpen(false); }}>
          <div className="room-photo-options">
            <p>{t("La photo reste dans le projet et n’apparaît pas sur le devis client.")}</p>
            <input ref={input} hidden type="file" accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (file) void upload(file);
              }} />
            <Button type="button" onClick={() => input.current?.click()} disabled={sending}>
              <Upload size={16} aria-hidden="true" />
              {sending ? t("Envoi…") : t("Choisir une photo")}
            </Button>
            {custom && (
              <Button type="button" variant="secondary" disabled={sending}
                onClick={() => { onChange(); setOpen(false); }}>
                {t("Revenir à la photo automatique")}
              </Button>
            )}
            {error && <p role="alert">{t(error.text, error.vars)}</p>}
          </div>
        </Modal>
      )}
    </>
  );
}
