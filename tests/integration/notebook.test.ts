import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import {
  addFile,
  createNote,
  deleteFile,
  dropIfEmpty,
  getFile,
  listNotes,
  photoToMoodBoard,
  updateNote,
} from "../../app/services/notebook.server";

const shop = "carnet-test.myshopify.com";
// JPEG minimal de 1 × 1 px.
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

test("carnet : note, photo, document, mood board, et rien hors du projet", async () => {
  const q = await createQuote(shop, { ...emptyQuote(), project: "Carnet" });
  const other = await createQuote(shop, { ...emptyQuote(), project: "Autre" });
  const note = await createNote(q.id, null, "  Mur : 4,20 m\r\n", "Salon");
  const photo = await addFile(q.id, note.id, new File([JPEG], "mur.jpg", { type: "image/jpeg" }));
  assert.equal(photo.kind, "photo");
  assert.equal(photo.width, 1);
  const pdf = await addFile(q.id, note.id, new File(["%PDF-1.7 x"], "Relevé.pdf"));
  assert.equal(pdf.kind, "file");
  assert.equal(pdf.name, "Relevé.pdf");

  await assert.rejects(addFile(q.id, note.id, new File(["<html>"], "page.html")), /Format non accepté/);
  await assert.rejects(addFile(q.id, note.id, new File(["<html>"], "faux.pdf")), /illisible/);
  await assert.rejects(addFile(q.id, note.id, new File([new Uint8Array(4_000_001)], "gros.pdf")), /4 Mo/);
  // Une note d'un autre projet ne reçoit rien, un fichier ne se lit pas d'ailleurs.
  await assert.rejects(addFile(other.id, note.id, new File(["%PDF"], "x.pdf")), /n'existe plus/);
  assert.equal(await getFile(other.id, pdf.id), null);
  await deleteFile(other.id, pdf.id);
  assert.ok(await getFile(q.id, pdf.id));

  await updateNote(q.id, note.id, "Mur : 4,25 m", "");
  const [n] = await listNotes(q.id);
  assert.equal(n.text, "Mur : 4,25 m");
  assert.equal(n.room, "");
  assert.equal(n.files.length, 2);

  await photoToMoodBoard(q.id, photo.id);
  assert.equal(await db.moodImage.count({ where: { quoteId: q.id } }), 1);
  await assert.rejects(photoToMoodBoard(q.id, pdf.id), /introuvable/);

  // Une note vide sans fichier disparaît ; une note avec fichiers reste.
  const empty = await createNote(q.id, null, "", "");
  await dropIfEmpty(q.id, empty.id);
  await dropIfEmpty(q.id, note.id);
  assert.equal((await listNotes(q.id)).length, 1);

  // Le devis supprimé emporte le carnet.
  await db.quote.delete({ where: { id: q.id } });
  assert.equal(await db.projectNoteFile.count({ where: { quoteId: q.id } }), 0);
  await db.quote.delete({ where: { id: other.id } });
});
