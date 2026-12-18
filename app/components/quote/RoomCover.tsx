import { Camera, Upload } from "lucide-react";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { roomPictures } from "../../domain/room-cover";
import { useT } from "../../i18n/react";
import { shownError, type Shown } from "../../lib/browser-error";
import { KeyedError } from "../../lib/keyed-error";
import { ProjectPreview } from "../ProjectPreview";
import { Button } from "../ui/button";
import { Modal } from "../ui/LazyDialogs";

const formats = ["image/jpeg", "image/png", "image/webp"];

export function RoomCover({ section, quoteId, cover }: {
  section: Parameters<typeof roomPictures>[0];
  quoteId: number;
  cover?: string;
}) {
  return (
    <ProjectPreview images={roomPictures(section)}
      custom={cover && `/app/quotes/${quoteId}/moodboard/image/${encodeURIComponent(cover)}`} />
  );
}

export function RoomEntry({ title, quoteId, custom, editable, disabled, onChange, children }: {
  title: string;
  quoteId: number;
  custom: boolean;
  editable: boolean;
  disabled: boolean;
  onChange: (id?: string) => void;
  children: ReactNode;
}) {
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<Shown | null>(null);
  const label = t("Photo de la pièce « {title} »", { title });
  const available = editable && !disabled && !sending;

  async function upload(files: FileList) {
    if (!available) return;
    const file = files[0];
    if (files.length !== 1 || !formats.includes(file.type)) {
      setError({ text: "Choisissez une seule photo au format JPEG, PNG ou WebP." });
      setOpen(true);
      return;
    }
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
      setOpen(true);
    } finally {
      setSending(false);
    }
  }

  // Les produits glissés depuis le catalogue restent gérés par l’éditeur.
  function dragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = available ? "copy" : "none";
    setOver(available);
  }

  const photoDrop = {
    onDragEnter: dragOver,
    onDragOver: dragOver,
    onDragLeave(event: DragEvent) {
      if (!over) return;
      event.stopPropagation();
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      setOver(false);
    },
    onDrop(event: DragEvent) {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.stopPropagation();
      setOver(false);
      void upload(event.dataTransfer.files);
    },
  };

  return (
    <div className="room-entry" {...(!open && photoDrop)}>
      {children}
      {editable && (
        <Button type="button" className="room-camera" size="icon" variant="outline" aria-label={label}
          title={label} disabled={!available} onClick={() => { setError(null); setOpen(true); }}>
          <Camera size={16} aria-hidden="true" />
        </Button>
      )}
      {!open && (over || sending) && (
        <span className="room-photo-feedback" role="status">{sending ? t("Envoi…") : t("Déposez la photo ici")}</span>
      )}
      {open && editable && (
        <Modal title={label} stable="sm" onClose={() => {
          if (sending) return;
          setOver(false);
          setOpen(false);
        }}>
          <div className="room-photo-options" {...photoDrop} data-over={over || undefined}>
            <div className="room-photo-drop">
              <strong>{t("Déposez la photo ici")}</strong>
              <span>JPEG · PNG · WebP</span>
              <input ref={input} hidden type="file" accept={formats.join(",")} disabled={!available}
                onChange={(e) => {
                  const files = e.currentTarget.files;
                  if (files?.length) void upload(files);
                  e.currentTarget.value = "";
                }} />
              <Button type="button" className="w-(--taille-180) max-w-full" onClick={() => input.current?.click()} disabled={!available}>
                <Upload size={16} aria-hidden="true" />
                {sending ? t("Envoi…") : t("Choisir une photo")}
              </Button>
            </div>
            {custom && (
              <Button type="button" variant="secondary" disabled={!available}
                onClick={() => { onChange(); setOpen(false); }}>
                {t("Revenir à la photo automatique")}
              </Button>
            )}
            {error && <p role="alert" className="m-0">{t(error.text, error.vars)}</p>}
            <p className="m-0">{t("La photo reste dans le projet et n’apparaît pas sur le devis client.")}</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
