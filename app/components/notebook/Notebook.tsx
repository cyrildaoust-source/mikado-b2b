import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useRevalidator } from "react-router";
import { Breadcrumb } from "../Breadcrumb";
import { PhotoViewer } from "../catalog/PhotoViewer";
import {
  FILE_ACCEPT,
  FILE_MAX_BYTES,
  MAX_FILES_PER_NOTE,
  NOTE_MAX_TEXT,
  PHOTO_MAX_SIDE,
  acceptedType,
  byDay,
  fileKind,
  formatLabel,
  formatSize,
  timeLabel,
} from "../../domain/notebook";
import type { NoteFileView, NoteView } from "../../services/notebook.server";

/**
 * Carnet du projet (Cyril, 10/12/2026) : notes, photos prises sur place et
 * documents, rangés par jour. Les photos sont réduites à 2 000 px dans le
 * navigateur ; chaque fichier part seul, sous 4 Mo.
 */

type Props = {
  id: number;
  number: string;
  project: string;
  rooms: string[];
  notes: NoteView[];
  me: number | null;
  now: string;
};

type Pending = { key: string; file: File; preview: string; error?: string };
type Filter = { kind: "all" | "photo" | "file" } | { kind: "room"; room: string };

/** Message d'erreur lisible : une coupure réseau ne s'affiche pas en anglais. */
function errorText(e: unknown, fallback: string) {
  if (e instanceof TypeError) return "Connexion interrompue. Vérifiez votre réseau, puis réessayez.";
  return e instanceof Error && e.message ? e.message : fallback;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Photo ramenée à 2 000 px de côté au plus, avant l'envoi. */
async function shrink(file: File): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name))
    return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const png = file.type === "image/png";
  if (scale === 1 && file.size < 2_500_000) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const type = png && file.size < FILE_MAX_BYTES ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.86));
  if (!blob) throw Error("Photo illisible.");
  const name = (file.name || "photo").replace(/\.\w+$/, "") + (type === "image/png" ? ".png" : ".jpg");
  return new File([blob], name, { type });
}

/** Photo prise par l'appareil : un nom lisible plutôt que « image.jpg ». */
function cameraName(file: File) {
  if (file.name && !/^image\.(jpe?g|png|heic)$/i.test(file.name)) return file;
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const name = `Photo ${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}h${p(d.getMinutes())}.jpg`;
  return new File([file], name, { type: file.type || "image/jpeg" });
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}
const CameraIcon = () => (
  <Icon>
    <path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h1.6l1-1.5h3.8l1 1.5h1.6A1.5 1.5 0 0 1 14 5.5v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />
    <circle cx="8" cy="8.5" r="2.25" />
  </Icon>
);
const PhotosIcon = () => (
  <Icon>
    <rect x="2" y="3" width="12" height="10" rx="1.5" />
    <path d="m2.5 11 3.2-3.2 2.3 2.3 1.6-1.6 3.9 3.9" />
    <circle cx="10.5" cy="6" r="1" />
  </Icon>
);
const ClipIcon = () => (
  <Icon>
    <path d="m13 7.5-5.2 5.2a3 3 0 0 1-4.3-4.3l5.6-5.6a2 2 0 0 1 2.9 2.9L6.4 11.3a1 1 0 0 1-1.4-1.4l4.8-4.8" />
  </Icon>
);

async function post(id: number, body: FormData) {
  const r = await fetch(`/app/quotes/${id}/carnet/api`, { method: "POST", body });
  const json = await r.json().catch(() => ({}));
  if (!r.ok || json.error) throw Error(json.error || "Action impossible.");
  return json;
}

const form = (fields: Record<string, string | Blob>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

/** Fichiers choisis : refus immédiat de ce que le serveur refuserait. */
function toPending(files: File[]): { ok: Pending[]; refused: string[] } {
  const ok: Pending[] = [];
  const refused: string[] = [];
  for (const raw of files) {
    const f = raw.type.startsWith("image/") ? cameraName(raw) : raw;
    const photo = /^image\/(jpeg|png|webp)$/.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
    if (!photo && !acceptedType(f.name)) {
      refused.push(`« ${f.name} » : format non accepté`);
      continue;
    }
    if (!photo && f.size > FILE_MAX_BYTES) {
      refused.push(`« ${f.name} » dépasse 4 Mo`);
      continue;
    }
    ok.push({
      key: `${f.name}-${f.size}-${f.lastModified}-${Math.random()}`,
      file: f,
      preview: photo ? URL.createObjectURL(f) : "",
    });
  }
  return { ok, refused };
}

function useObjectUrls(pending: Pending[]) {
  const all = useRef(new Set<string>());
  useEffect(() => {
    for (const p of pending) if (p.preview) all.current.add(p.preview);
  }, [pending]);
  useEffect(() => () => all.current.forEach((u) => URL.revokeObjectURL(u)), []);
}

/** Boutons d'ajout : appareil photo (au doigt), photos, document. */
function AddFiles({ onFiles, disabled }: { onFiles: (f: File[]) => void; disabled: boolean }) {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    onFiles([...(e.target.files ?? [])]);
    e.target.value = "";
  };
  return (
    <div className="nb-add">
      <label className={`button nb-add-camera${disabled ? " is-disabled" : ""}`}>
        <CameraIcon />
        <span>Prendre une photo</span>
        <input type="file" accept="image/*" capture="environment" onChange={pick} disabled={disabled} />
      </label>
      <label className={`button${disabled ? " is-disabled" : ""}`}>
        <PhotosIcon />
        <span>Photos</span>
        <input type="file" accept="image/*" multiple onChange={pick} disabled={disabled} />
      </label>
      <label className={`button${disabled ? " is-disabled" : ""}`}>
        <ClipIcon />
        <span>Document</span>
        <input type="file" accept={FILE_ACCEPT} multiple onChange={pick} disabled={disabled} />
      </label>
    </div>
  );
}

function PendingList({ pending, onRemove, disabled }: { pending: Pending[]; onRemove: (key: string) => void; disabled: boolean }) {
  if (!pending.length) return null;
  const photos = pending.filter((p) => p.preview);
  const files = pending.filter((p) => !p.preview);
  return (
    <div className="nb-pending">
      {photos.length > 0 && (
        <ul className="nb-pending-photos" aria-label="Photos à envoyer">
          {photos.map((p) => (
            <li key={p.key} className={p.error ? "has-error" : undefined} title={p.error}>
              <img src={p.preview} alt={p.file.name} />
              <button
                type="button"
                className="nb-remove"
                aria-label={`Retirer ${p.file.name}`}
                disabled={disabled}
                onClick={() => onRemove(p.key)}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="nb-pending-files" aria-label="Documents à envoyer">
          {files.map((p) => (
            <li key={p.key} className={p.error ? "has-error" : undefined}>
              <span className="nb-file-badge">{formatLabel(p.file.name)}</span>
              <span className="nb-file-name">{p.file.name}</span>
              <span className="nb-file-size">{formatSize(p.file.size)}</span>
              <button
                type="button"
                className="nb-remove"
                aria-label={`Retirer ${p.file.name}`}
                disabled={disabled}
                onClick={() => onRemove(p.key)}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {pending.some((p) => p.error) && (
        <ul className="nb-pending-errors" role="alert">
          {pending
            .filter((p) => p.error)
            .map((p) => (
              <li key={p.key}>{p.error}</li>
            ))}
        </ul>
      )}
    </div>
  );
}

function RoomSelect({ rooms, value, onChange, disabled }: { rooms: string[]; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const all = value && !rooms.includes(value) ? [...rooms, value] : rooms;
  if (!all.length) return null;
  return (
    <label className="nb-room">
      <span className="visually-hidden">Pièce</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="">Tout le projet</option>
        {all.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Envoie les fichiers un par un ; rend ceux qui ont échoué, avec la raison. */
async function uploadAll(id: number, note: string, pending: Pending[], progress: (n: number) => void) {
  const failed: Pending[] = [];
  let n = 0;
  for (const p of pending) {
    progress(++n);
    try {
      const file = p.preview ? await shrink(p.file) : p.file;
      if (file.size > FILE_MAX_BYTES) throw Error(`« ${p.file.name} » dépasse 4 Mo.`);
      await post(id, form({ intent: "upload", note, file }));
    } catch (e) {
      failed.push({ ...p, error: errorText(e, `« ${p.file.name} » n'a pas été envoyé.`) });
    }
  }
  return failed;
}

function Composer({ id, rooms, onSaved }: { id: number; rooms: string[]; onSaved: () => void }) {
  const [text, setText] = useState("");
  const [room, setRoom] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  // Note déjà créée dont des fichiers n'ont pas pu partir : « Réessayer » les y ajoute.
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useObjectUrls(pending);

  useEffect(() => {
    const t = area.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 420)}px`;
  }, [text]);

  const add = (files: File[]) => {
    const { ok, refused } = toPending(files);
    const space = MAX_FILES_PER_NOTE - pending.length;
    setPending((cur) => [...cur, ...ok.slice(0, Math.max(0, space))]);
    const msgs = [...refused];
    if (ok.length > space) msgs.push(`${MAX_FILES_PER_NOTE} fichiers au plus par note.`);
    setError(msgs.length ? msgs.join(" · ") : null);
  };

  const empty = !text.trim() && !pending.length;
  async function save() {
    if (busy || empty) return;
    setError(null);
    try {
      let note = retryNote;
      if (!note) {
        setBusy("Enregistrement…");
        note = (await post(id, form({ intent: "create", text, room }))).note.id as string;
        setText("");
      }
      const failed = await uploadAll(id, note, pending, (n) =>
        setBusy(pending.length > 1 ? `Envoi ${n} sur ${pending.length}…` : "Envoi…"),
      );
      setPending(failed);
      if (failed.length) {
        setRetryNote(note);
        setError(
          failed.length === pending.length
            ? "La note est enregistrée, mais ses fichiers ne sont pas partis."
            : `La note est enregistrée. ${plural(failed.length, "fichier n'est pas parti", "fichiers ne sont pas partis")}.`,
        );
      } else {
        setRetryNote(null);
        setRoom("");
      }
      onSaved();
    } catch (e) {
      setError(errorText(e, "La note n'a pas été enregistrée."));
    } finally {
      setBusy(null);
    }
  }

  async function forget(key: string) {
    const left = pending.filter((p) => p.key !== key);
    setPending(left);
    if (!left.length && retryNote) {
      // Plus rien à envoyer : une note restée vide disparaît.
      await post(id, form({ intent: "drop-if-empty", note: retryNote })).catch(() => {});
      setRetryNote(null);
      setError(null);
      onSaved();
    }
  }

  return (
    <section
      className={`nb-composer${drag ? " is-drag" : ""}`}
      aria-label="Nouvelle note"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (!busy && e.dataTransfer.files.length) add([...e.dataTransfer.files]);
      }}
    >
      {retryNote ? (
        <p className="nb-retry-note">La note est dans le carnet. Il reste à envoyer :</p>
      ) : (
        <textarea
          ref={area}
          aria-label="Note"
          rows={3}
          maxLength={NOTE_MAX_TEXT}
          placeholder="Une mesure, une contrainte du lieu, ce que le client a dit…"
          value={text}
          disabled={!!busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void save();
            }
          }}
        />
      )}
      <PendingList pending={pending} onRemove={(k) => void forget(k)} disabled={!!busy} />
      {error && (
        <p className="nb-error" role="alert">
          {error}
        </p>
      )}
      <div className="nb-composer-bar">
        <AddFiles onFiles={add} disabled={!!busy} />
        <div className="nb-composer-end">
          {!retryNote && <RoomSelect rooms={rooms} value={room} onChange={setRoom} disabled={!!busy} />}
          <button type="button" className="primary nb-save" disabled={!!busy || empty} onClick={() => void save()}>
            {busy ?? (retryNote ? "Réessayer l'envoi" : "Enregistrer")}
          </button>
        </div>
      </div>
      <p className="nb-drop-hint" aria-hidden="true">
        Déposez ici des photos ou des documents
      </p>
    </section>
  );
}

function FileRow({ id, f, onRemove, disabled }: { id: number; f: NoteFileView; onRemove?: () => void; disabled?: boolean }) {
  const url = `/app/quotes/${id}/carnet/fichier/${f.id}`;
  return (
    <li>
      <a className="nb-file-link" href={url} target="_blank" rel="noreferrer">
        <span className="nb-file-badge">{formatLabel(f.name)}</span>
        <span className="nb-file-name">{f.name}</span>
        <span className="nb-file-size">{formatSize(f.size)}</span>
      </a>
      {onRemove ? (
        <button type="button" className="nb-remove" aria-label={`Retirer ${f.name}`} disabled={disabled} onClick={onRemove}>
          <span aria-hidden="true">×</span>
        </button>
      ) : (
        <a className="nb-file-download" href={`${url}?telecharger`} download={f.name} aria-label={`Télécharger ${f.name}`}>
          Télécharger
        </a>
      )}
    </li>
  );
}

function Photos({ id, photos, onOpen, onRemove, disabled }: {
  id: number;
  photos: NoteFileView[];
  onOpen?: (i: number) => void;
  onRemove?: (f: NoteFileView) => void;
  disabled?: boolean;
}) {
  if (!photos.length) return null;
  const single = photos.length === 1 && !onRemove;
  const p0 = photos[0];
  return (
    <ul
      className={single ? "nb-photos is-single" : "nb-photos"}
      style={single && p0.width && p0.height ? { ["--nb-ratio" as string]: `${p0.width} / ${p0.height}` } : undefined}
    >
      {photos.map((f, i) => (
        <li key={f.id}>
          {onRemove ? (
            <>
              <img src={`/app/quotes/${id}/carnet/fichier/${f.id}`} alt={f.name} loading="lazy" />
              <button type="button" className="nb-remove" aria-label={`Retirer ${f.name}`} disabled={disabled} onClick={() => onRemove(f)}>
                <span aria-hidden="true">×</span>
              </button>
            </>
          ) : (
            <button type="button" className="nb-photo-open" aria-label={`Agrandir ${f.name}`} onClick={() => onOpen?.(i)}>
              <img src={`/app/quotes/${id}/carnet/fichier/${f.id}`} alt={f.name} loading="lazy" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function NoteCard({ id, note, rooms, me, onChanged }: { id: number; note: NoteView; rooms: string[]; me: number | null; onChanged: () => void }) {
  const [mode, setMode] = useState<"view" | "edit" | "confirm">("view");
  const [text, setText] = useState(note.text);
  const [room, setRoom] = useState(note.room);
  const [removed, setRemoved] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Photos déjà versées au mood board depuis cette page : pas de doublon.
  const [onBoard, setOnBoard] = useState<string[]>([]);
  const area = useRef<HTMLTextAreaElement>(null);
  useObjectUrls(pending);

  useEffect(() => {
    const t = area.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 520)}px`;
  }, [text, mode]);

  const photos = note.files.filter((f) => f.kind === "photo");
  const docs = note.files.filter((f) => f.kind !== "photo");
  const keptPhotos = photos.filter((f) => !removed.includes(f.id));
  const keptDocs = docs.filter((f) => !removed.includes(f.id));
  const edited = +new Date(note.updatedAt) - +new Date(note.createdAt) > 60_000;

  const startEdit = () => {
    setText(note.text);
    setRoom(note.room);
    setRemoved([]);
    setPending([]);
    setError(null);
    setMode("edit");
  };

  async function saveEdit() {
    setError(null);
    const leftFiles = note.files.length - removed.length + pending.length;
    if (!text.trim() && !leftFiles) {
      setMode("confirm");
      return;
    }
    try {
      setBusy("Enregistrement…");
      await post(id, form({ intent: "update", note: note.id, text, room }));
      for (const f of removed) await post(id, form({ intent: "delete-file", file: f }));
      setRemoved([]);
      const failed = await uploadAll(id, note.id, pending, (n) =>
        setBusy(pending.length > 1 ? `Envoi ${n} sur ${pending.length}…` : "Envoi…"),
      );
      setPending(failed);
      if (failed.length) setError(`${plural(failed.length, "fichier n'est pas parti", "fichiers ne sont pas partis")}.`);
      else setMode("view");
      onChanged();
    } catch (e) {
      setError(errorText(e, "La note n'a pas été enregistrée."));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    try {
      setBusy("Suppression…");
      await post(id, form({ intent: "delete", note: note.id }));
      onChanged();
    } catch (e) {
      setError(errorText(e, "La note n'a pas été supprimée."));
      setBusy(null);
    }
  }

  async function toMoodBoard(f: NoteFileView) {
    try {
      await post(id, form({ intent: "to-moodboard", file: f.id }));
      setOnBoard((b) => [...b, f.id]);
      setNotice(null);
    } catch (e) {
      setNotice(errorText(e, "La photo n'a pas été ajoutée."));
    }
  }

  const meta = (
    <div className="nb-note-meta">
      <time dateTime={note.createdAt}>{timeLabel(new Date(note.createdAt))}</time>
      {note.room && <span className="nb-room-tag">{note.room}</span>}
      {note.author && note.authorId !== me && <span className="nb-author">{note.author}</span>}
      {edited && mode === "view" && <span className="nb-edited">modifiée</span>}
    </div>
  );

  if (mode === "edit")
    return (
      <article className="nb-note is-editing">
        {meta}
        <textarea
          ref={area}
          aria-label="Note"
          rows={3}
          maxLength={NOTE_MAX_TEXT}
          value={text}
          disabled={!!busy}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void saveEdit();
            }
            if (e.key === "Escape" && !busy) setMode("view");
          }}
        />
        <Photos id={id} photos={keptPhotos} onRemove={(f) => setRemoved((r) => [...r, f.id])} disabled={!!busy} />
        {keptDocs.length > 0 && (
          <ul className="nb-files">
            {keptDocs.map((f) => (
              <FileRow key={f.id} id={id} f={f} disabled={!!busy} onRemove={() => setRemoved((r) => [...r, f.id])} />
            ))}
          </ul>
        )}
        <PendingList pending={pending} onRemove={(k) => setPending((p) => p.filter((x) => x.key !== k))} disabled={!!busy} />
        {error && (
          <p className="nb-error" role="alert">
            {error}
          </p>
        )}
        <div className="nb-composer-bar">
          <AddFiles
            disabled={!!busy}
            onFiles={(files) => {
              const { ok, refused } = toPending(files);
              setPending((cur) => [...cur, ...ok]);
              setError(refused.length ? refused.join(" · ") : null);
            }}
          />
          <div className="nb-composer-end">
            <RoomSelect rooms={rooms} value={room} onChange={setRoom} disabled={!!busy} />
            <button type="button" disabled={!!busy} onClick={() => setMode("view")}>
              Annuler
            </button>
            <button type="button" className="primary" disabled={!!busy} onClick={() => void saveEdit()}>
              {busy ?? "Enregistrer"}
            </button>
          </div>
        </div>
      </article>
    );

  return (
    <article className="nb-note">
      <header className="nb-note-head">
        {meta}
        {mode === "view" && (
          <div className="nb-note-actions">
            <button type="button" className="nb-text-action" onClick={startEdit}>
              Modifier
            </button>
            <button type="button" className="nb-text-action" onClick={() => setMode("confirm")}>
              Supprimer
            </button>
          </div>
        )}
      </header>
      {note.text && <p className="nb-text">{note.text}</p>}
      <Photos id={id} photos={photos} onOpen={setViewer} />
      {docs.length > 0 && (
        <ul className="nb-files">
          {docs.map((f) => (
            <FileRow key={f.id} id={id} f={f} />
          ))}
        </ul>
      )}
      {mode === "confirm" && (
        <div className="nb-confirm" role="alertdialog" aria-label="Supprimer la note">
          <p>
            Supprimer cette note
            {note.files.length === 1 ? " et son fichier" : note.files.length > 1 ? ` et ses ${note.files.length} fichiers` : ""} ?
          </p>
          <div>
            <button type="button" disabled={!!busy} onClick={() => setMode("view")}>
              Garder
            </button>
            <button type="button" className="danger" disabled={!!busy} onClick={() => void remove()}>
              {busy ?? "Supprimer"}
            </button>
          </div>
        </div>
      )}
      {error && mode !== "confirm" && (
        <p className="nb-error" role="alert">
          {error}
        </p>
      )}
      {viewer !== null && (
        <PhotoViewer
          images={photos.map((f) => ({ url: `/app/quotes/${id}/carnet/fichier/${f.id}`, alt: f.name }))}
          index={viewer}
          onIndex={(i) => {
            setViewer(i);
            setNotice(null);
          }}
          onClose={() => {
            setViewer(null);
            setNotice(null);
          }}
          title={note.room || "Carnet"}
          actions={
            <>
              {notice && (
                <span className="nb-viewer-notice" role="status">
                  {notice}
                </span>
              )}
              <button
                type="button"
                disabled={onBoard.includes(photos[viewer]?.id)}
                onClick={() => void toMoodBoard(photos[viewer])}
              >
                {onBoard.includes(photos[viewer]?.id) ? "Sur le mood board" : "Mettre sur le mood board"}
              </button>
              <a
                className="button"
                href={`/app/quotes/${id}/carnet/fichier/${photos[viewer]?.id}?telecharger`}
                download={photos[viewer]?.name}
              >
                Télécharger
              </a>
            </>
          }
        />
      )}
    </article>
  );
}

export function Notebook({ id, number, project, rooms, notes, me, now }: Props) {
  const revalidator = useRevalidator();
  const refresh = () => revalidator.revalidate();
  const [filter, setFilter] = useState<Filter>({ kind: "all" });

  const counts = useMemo(() => {
    const files = notes.flatMap((n) => n.files);
    return {
      photo: files.filter((f) => fileKind(f.mime) === "photo").length,
      file: files.filter((f) => fileKind(f.mime) !== "photo").length,
    };
  }, [notes]);
  const usedRooms = useMemo(
    () => [...new Set(notes.map((n) => n.room).filter(Boolean))].sort((a, b) => {
      const ia = rooms.indexOf(a), ib = rooms.indexOf(b);
      return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib) || a.localeCompare(b, "fr");
    }),
    [notes, rooms],
  );
  // Une pièce filtrée qui n'a plus de note : retour à tout le carnet.
  useEffect(() => {
    if (filter.kind === "room" && !usedRooms.includes(filter.room)) setFilter({ kind: "all" });
    if ((filter.kind === "photo" || filter.kind === "file") && !counts[filter.kind]) setFilter({ kind: "all" });
  }, [filter, usedRooms, counts]);

  const shown = notes.filter((n) =>
    filter.kind === "all"
      ? true
      : filter.kind === "room"
        ? n.room === filter.room
        : n.files.some((f) => f.kind === filter.kind),
  );
  const days = byDay(shown, new Date(now));
  const showFilters = notes.length > 1 && (counts.photo > 0 || counts.file > 0 || usedRooms.length > 0);
  const pressed = (f: Filter) =>
    f.kind === filter.kind && (f.kind !== "room" || (filter.kind === "room" && f.room === filter.room));
  const filters: { f: Filter; label: string; count?: number }[] = [
    { f: { kind: "all" }, label: "Tout", count: notes.length },
    ...(counts.photo ? [{ f: { kind: "photo" } as Filter, label: "Photos", count: counts.photo }] : []),
    ...(counts.file ? [{ f: { kind: "file" } as Filter, label: "Documents", count: counts.file }] : []),
    ...usedRooms.map((room) => ({ f: { kind: "room", room } as Filter, label: room })),
  ];

  return (
    <main className="workspace nb-page">
      <Breadcrumb
        items={[
          { label: "Devis", to: "/app/devis" },
          { label: `${number} · ${project}`, to: `/app/quotes/${id}` },
          { label: "Carnet" },
        ]}
      />
      <header className="nb-head">
        <div>
          <h1>Carnet</h1>
          <p className="nb-lede">
            Notes, photos de visite et documents du projet. Rien n'en paraît dans le devis ni chez le client.
          </p>
        </div>
        <div className="nb-head-actions">
          <Link className="button" to={`/app/quotes/${id}`}>
            Devis
          </Link>
          <Link className="button" to={`/app/quotes/${id}/moodboard`}>
            Mood board
          </Link>
        </div>
      </header>

      <Composer id={id} rooms={rooms} onSaved={refresh} />

      {showFilters && (
        <div className="nb-filters" role="group" aria-label="Afficher">
          {filters.map(({ f, label, count }) => (
            <button
              key={f.kind === "room" ? `room:${f.room}` : f.kind}
              type="button"
              aria-pressed={pressed(f)}
              onClick={() => setFilter(f)}
            >
              {label}
              {count !== undefined && <span className="nb-count">{count}</span>}
            </button>
          ))}
        </div>
      )}

      {notes.length === 0 ? (
        <div className="nb-empty">
          <p className="nb-empty-title">Le carnet est vide</p>
          <p>
            Sur place, prenez les photos avec votre téléphone : elles arrivent ici avec vos notes. Ajoutez aussi les
            plans, relevés et devis d'artisans reçus.
          </p>
        </div>
      ) : (
        days.map((d) => (
          <section key={d.key} className="nb-day" aria-label={d.label}>
            <h2>{d.label}</h2>
            {d.notes.map((n) => (
              <NoteCard key={n.id} id={id} note={n} rooms={rooms} me={me} onChanged={refresh} />
            ))}
          </section>
        ))
      )}
    </main>
  );
}
