/**
 * Carnet du projet (Cyril, 10/12/2026) : notes, photos prises sur place et
 * pièces jointes d'un devis. Règles communes au navigateur et au serveur.
 */

/** Texte d'une note : assez pour un compte rendu de visite. */
export const NOTE_MAX_TEXT = 10_000;
/** Un fichier par envoi, sous la limite de 4,5 Mo d'une requête Vercel. */
export const FILE_MAX_BYTES = 4_000_000;
/** Photo réduite dans le navigateur avant l'envoi. */
export const PHOTO_MAX_SIDE = 2000;
/** Photos et documents d'un projet, toutes notes confondues. */
export const MAX_FILES_PER_PROJECT = 200;
/** Photos et documents d'une note. */
export const MAX_FILES_PER_NOTE = 20;

export type FileKind = "photo" | "file";

/** Formats acceptés, par extension. Les photos sont ramenées en JPEG ou PNG. */
const TYPES: ReadonlyMap<string, string> = new Map(Object.entries({
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  txt: "text/plain",
  csv: "text/csv",
  dwg: "application/acad",
  dxf: "application/dxf",
  skp: "application/vnd.sketchup.skp",
  zip: "application/zip",
}));

/** Valeur de l'attribut accept du sélecteur de documents. */
export const FILE_ACCEPT = [...TYPES.keys()]
  .map((e) => `.${e}`)
  .join(",");

const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];

export function extension(name: string) {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
}

/** Type enregistré d'un fichier accepté, ou null. Le nom fait foi, pas le navigateur. */
export function acceptedType(name: string): string | null {
  return TYPES.get(extension(name)) ?? null;
}

/** Photo affichée dans la grille, ou document listé sous la note. */
export function fileKind(mime: string): FileKind {
  return PHOTO_MIMES.includes(mime) ? "photo" : "file";
}

/** Nom gardé : sans chemin ni caractère de contrôle, 120 caractères au plus. */
export function safeName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f"]/g, "").replace(/\s+/g, " ").trim();
  if (clean.length <= 120) return clean || "document";
  const ext = extension(clean);
  return ext ? `${clean.slice(0, 119 - ext.length)}.${ext}` : clean.slice(0, 120);
}

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

/**
 * Le contenu correspond-il au type annoncé ? Vérifié pour ce que le
 * navigateur ouvre lui-même (photos, PDF) et pour les formats en archive.
 * Les autres formats sont toujours servis en téléchargement.
 */
export function contentMatches(bytes: Uint8Array, mime: string) {
  switch (mime) {
    case "image/jpeg":
      return starts(bytes, [0xff, 0xd8, 0xff]);
    case "image/png":
      return starts(bytes, [0x89, 0x50, 0x4e, 0x47]);
    case "image/webp":
      return starts(bytes, [0x52, 0x49, 0x46, 0x46]) && starts(bytes, [0x57, 0x45, 0x42, 0x50], 8);
    case "application/pdf":
      return starts(bytes, [0x25, 0x50, 0x44, 0x46]);
    case "application/zip":
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    case "application/vnd.oasis.opendocument.text":
    case "application/vnd.oasis.opendocument.spreadsheet":
      return starts(bytes, [0x50, 0x4b]);
    default:
      return bytes.length > 0;
  }
}

/** Ouvert dans l'onglet (photo, PDF) ; le reste se télécharge. */
export function opensInline(mime: string) {
  return PHOTO_MIMES.includes(mime) || mime === "application/pdf";
}

/** En-tête Content-Disposition, nom accentué compris (RFC 6266). */
export function contentDisposition(name: string, inline: boolean) {
  const ascii = safeName(name).replace(/[^\x20-\x7e]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safeName(name))}`;
}

/** « 820 Ko », « 1,4 Mo ». */
export function formatSize(bytes: number) {
  if (bytes < 1000) return `${bytes} o`;
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1000))} Ko`;
  return `${(bytes / 1_000_000).toLocaleString("fr-BE", { maximumFractionDigits: 1 })} Mo`;
}

/** Libellé court du format, sur l'icône du document. */
export function formatLabel(name: string) {
  const ext = extension(name);
  if (ext === "jpeg") return "JPG";
  return (ext || "doc").toUpperCase().slice(0, 4);
}

const ZONE = "Europe/Brussels";
const dayKey = (d: Date) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** Jour d'une note, à l'heure de Bruxelles : « Aujourd'hui », « Hier », « lundi 8 décembre ». */
export function dayLabel(date: Date, now: Date) {
  const key = dayKey(date);
  if (key === dayKey(now)) return "Aujourd'hui";
  if (key === dayKey(new Date(now.getTime() - 86_400_000))) return "Hier";
  const sameYear = key.slice(0, 4) === dayKey(now).slice(0, 4);
  const label = new Intl.DateTimeFormat("fr-BE", {
    timeZone: ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: sameYear ? undefined : "numeric",
  }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Heure d'une note, à l'heure de Bruxelles : « 14:05 ». */
export function timeLabel(date: Date) {
  return new Intl.DateTimeFormat("fr-BE", { timeZone: ZONE, hour: "2-digit", minute: "2-digit" }).format(date);
}

/** Notes regroupées par jour, de la plus récente à la plus ancienne. */
export function byDay<T extends { createdAt: string | Date }>(notes: T[], now: Date) {
  const days: { key: string; label: string; notes: T[] }[] = [];
  const sorted = [...notes].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  for (const n of sorted) {
    const d = new Date(n.createdAt);
    const key = dayKey(d);
    const last = days[days.length - 1];
    if (last?.key === key) last.notes.push(n);
    else days.push({ key, label: dayLabel(d, now), notes: [n] });
  }
  return days;
}
