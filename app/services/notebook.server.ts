import db from "../db.server";
import {
  FILE_MAX_BYTES,
  MAX_FILES_PER_NOTE,
  MAX_FILES_PER_PROJECT,
  NOTE_MAX_TEXT,
  acceptedType,
  contentMatches,
  fileKind,
  safeName,
} from "../domain/notebook";
import { MAX_UPLOADS } from "../domain/moodboard";
import { imageSize } from "./image-size";

/** Carnet du projet : notes, photos et documents (Cyril, 10/12/2026). */

const fileSelect = {
  id: true,
  kind: true,
  mime: true,
  name: true,
  size: true,
  width: true,
  height: true,
} as const;

export async function listNotes(quoteId: number) {
  const notes = await db.projectNote.findMany({
    where: { quoteId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      text: true,
      room: true,
      createdAt: true,
      updatedAt: true,
      authorId: true,
      author: { select: { name: true } },
      files: { select: fileSelect, orderBy: { createdAt: "asc" } },
    },
  });
  return notes.map(({ author, ...n }) => ({
    ...n,
    author: author?.name ?? "",
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  }));
}

export type NoteView = Awaited<ReturnType<typeof listNotes>>[number];
export type NoteFileView = NoteView["files"][number];

const cleanText = (t: unknown) => String(t ?? "").replace(/\r\n?/g, "\n").trim().slice(0, NOTE_MAX_TEXT);
const cleanRoom = (r: unknown) => String(r ?? "").trim().slice(0, 150);

async function noteOf(quoteId: number, noteId: string) {
  const n = await db.projectNote.findFirst({ where: { id: noteId, quoteId }, select: { id: true } });
  if (!n) throw Error("Cette note n'existe plus. Rechargez la page.");
  return n;
}

export async function createNote(quoteId: number, authorId: number | null, text: unknown, room: unknown) {
  return db.projectNote.create({
    data: { quoteId, authorId, text: cleanText(text), room: cleanRoom(room) },
    select: { id: true },
  });
}

export async function updateNote(quoteId: number, noteId: string, text: unknown, room: unknown) {
  await noteOf(quoteId, noteId);
  await db.projectNote.update({
    where: { id: noteId },
    data: { text: cleanText(text), room: cleanRoom(room) },
  });
}

export async function deleteNote(quoteId: number, noteId: string) {
  await db.projectNote.deleteMany({ where: { id: noteId, quoteId } });
}

/** Une note vide de texte et de fichiers ne reste pas (envoi des photos échoué). */
export async function dropIfEmpty(quoteId: number, noteId: string) {
  await db.projectNote.deleteMany({
    where: { id: noteId, quoteId, text: "", files: { none: {} } },
  });
}

export async function addFile(quoteId: number, noteId: string, file: File) {
  await noteOf(quoteId, noteId);
  const mime = acceptedType(file.name);
  if (!mime)
    throw Error("Format non accepté. Photos, PDF, Word, Excel, PowerPoint, DWG, DXF, SketchUp, texte ou zip.");
  if (file.size > FILE_MAX_BYTES) throw Error(`« ${safeName(file.name)} » dépasse 4 Mo.`);
  if (file.size === 0) throw Error(`« ${safeName(file.name)} » est vide.`);
  const [inNote, inProject] = await Promise.all([
    db.projectNoteFile.count({ where: { noteId } }),
    db.projectNoteFile.count({ where: { quoteId } }),
  ]);
  if (inNote >= MAX_FILES_PER_NOTE) throw Error(`${MAX_FILES_PER_NOTE} fichiers au plus par note.`);
  if (inProject >= MAX_FILES_PER_PROJECT)
    throw Error(`Le carnet de ce projet est plein (${MAX_FILES_PER_PROJECT} fichiers).`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!contentMatches(bytes, mime)) throw Error(`« ${safeName(file.name)} » est illisible ou n'est pas du format annoncé.`);
  const kind = fileKind(mime);
  const size = kind === "photo" ? imageSize(bytes, mime) : null;
  if (kind === "photo" && !size) throw Error("Photo illisible.");
  return db.projectNoteFile.create({
    data: {
      noteId,
      quoteId,
      kind,
      mime,
      name: safeName(file.name),
      size: bytes.length,
      data: bytes,
      width: size?.width ?? null,
      height: size?.height ?? null,
    },
    select: fileSelect,
  });
}

export async function deleteFile(quoteId: number, fileId: string) {
  await db.projectNoteFile.deleteMany({ where: { id: fileId, quoteId } });
}

export async function getFile(quoteId: number, fileId: string) {
  return db.projectNoteFile.findFirst({ where: { id: fileId, quoteId } });
}

/** Une photo du carnet rejoint les photos ajoutées du mood board. */
export async function photoToMoodBoard(quoteId: number, fileId: string) {
  const f = await getFile(quoteId, fileId);
  if (!f || f.kind !== "photo") throw Error("Photo introuvable.");
  if ((await db.moodImage.count({ where: { quoteId } })) >= MAX_UPLOADS)
    throw Error(`Le mood board a déjà ${MAX_UPLOADS} photos ajoutées.`);
  await db.moodImage.create({
    data: {
      quoteId,
      mime: f.mime,
      data: f.data,
      width: f.width ?? 1,
      height: f.height ?? 1,
      name: f.name,
    },
  });
}
