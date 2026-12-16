import assert from "node:assert/strict";
import test from "node:test";
import db from "../../app/db.server";
import { addFile, createNotebook, getFile, getNotebook, importLegacy, photoToMoodBoard } from "../../app/services/carnets.server";
import { issuePhoto, quoteIssues, reportIssue } from "../../app/services/delivery-issues.server";
import { addLibrary, deleteLibrary, getLibraryImage, getLibraryImageSized } from "../../app/services/library.server";
import { setMailTransport } from "../../app/services/mail.server";
import { addUpload, getUpload } from "../../app/services/mood-image.server";
import { storeFile } from "../../app/services/object-storage.server";
import { storage } from "../supabase-storage";

const shop = "fichiers.test";

const png = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
));

const file = new File([png], "mur.png", { type: "image/png" });

test("les images PostgreSQL restent lisibles avant leur transfert dans le stockage privé", async (t) => {
  const http = storage(t);
  process.env.MIKADO_BACKEND = "postgres";
  const quote = await db.quote.create({ data: { shop, title: "Test", customer: "", state: "{}" } });
  const photo = await addUpload(quote.id, file);
  const row = await db.moodImage.findUniqueOrThrow({ where: { id: photo.id } });
  assert.equal(row.dataPath, null);
  assert.deepEqual(row.data, png);
  process.env.MIKADO_BACKEND = "supabase";
  assert.deepEqual((await getUpload(quote.id, photo.id))?.data, png);
  assert.equal(http.mock.callCount(), 0);
});

test("les fichiers du carnet et des planches restent limités au bureau et au devis", async (t) => {
  const http = storage(t);
  const user = await db.user.create({ data: { email: "fichiers@carnet.test", name: "Anne" } });
  const who = { userId: user.id, owners: [user.id], admin: false };
  const quote = await db.quote.create({ data: { shop, ownerId: user.id, title: "Test", customer: "", state: "{}" } });
  const { id } = await createNotebook(who, { shop, quoteId: quote.id });
  const attachment = await addFile(who, id, file);
  const row = await db.notebookFile.findUniqueOrThrow({ where: { id: attachment.id } });
  assert.equal(row.data, null);
  assert.match(row.dataPath ?? "", /^v1\/notebookfile\//);
  assert.ok(!("dataPath" in attachment));
  assert.deepEqual((await getFile(who, id, attachment.id))?.data, png);
  await photoToMoodBoard(who, id, attachment.id, shop);
  const copy = await db.moodImage.findFirstOrThrow({ where: { quoteId: quote.id } });
  assert.equal(copy.data, null);
  assert.match(copy.dataPath ?? "", /^v1\/moodimage\//);
  assert.deepEqual((await getUpload(quote.id, copy.id))?.data, png);
  const direct = await addUpload(quote.id, file);
  assert.ok(!("dataPath" in direct));
  assert.deepEqual((await getUpload(quote.id, direct.id))?.data, png);
  const calls = http.mock.callCount();
  await assert.rejects(getFile({ userId: -1, owners: [-1], admin: false }, id, attachment.id));
  assert.equal(await getUpload(-1, copy.id), null);
  assert.equal(http.mock.callCount(), calls);
});

test("la reprise des notes recopie la pièce jointe depuis le stockage privé", async (t) => {
  storage(t);
  const who = { userId: null, owners: null, admin: true };
  const quote = await db.quote.create({ data: { shop, title: "Notes", customer: "", state: "{}" } });
  const note = await db.projectNote.create({ data: { quoteId: quote.id } });
  const stored = await storeFile("projectnotefile", png, file.type);
  await db.projectNoteFile.create({
    data: {
      noteId: note.id, quoteId: quote.id, name: file.name, size: file.size, kind: "photo",
      mime: file.type, dataPath: stored.path,
    },
  });
  assert.equal(await importLegacy(who, shop, [quote.id]), 1);
  assert.equal(await importLegacy(who, shop, [quote.id]), 0);
  const { id } = await db.notebook.findUniqueOrThrow({ where: { legacyQuoteId: quote.id } });
  const notebook = await getNotebook(who, id);
  assert.ok(!("dataPath" in notebook.files[0]));
  assert.deepEqual((await getFile(who, id, notebook.files[0].id))?.data, png);
});

test("la matière est servie par l’application et sa miniature disparaît après suppression", async (t) => {
  storage(t);
  const material = await addLibrary({ maker: "Test", collection: "Lin", colour: "Vert", file });
  assert.ok(!("dataPath" in material));
  const row = await db.libraryMaterial.findUniqueOrThrow({ where: { id: material.id } });
  assert.equal(row.data, null);
  assert.match(row.dataPath ?? "", /^v1\/librarymaterial\//);
  assert.deepEqual((await getLibraryImage(row.id))?.data, png);
  assert.ok(await getLibraryImageSized(row.id, 240));
  await deleteLibrary([row.id]);
  assert.equal(await getLibraryImageSized(row.id, 240), null);
});

test("la photo du signalement ne peut être relue avec un autre devis", async (t) => {
  storage(t);
  setMailTransport(async () => ({ sent: true, id: "test" }));
  t.after(() => setMailTransport(null));
  const q = await db.quote.create({ data: { shop, title: "Test", customer: "", state: "{}", status: "converted" } });
  const id = await reportIssue(shop, q.id, null, { kind: "broken", product: "Chaise", description: "Pied cassé" }, file);
  const row = await db.deliveryIssue.findUniqueOrThrow({ where: { id } });
  assert.equal(row.photo, null);
  assert.match(row.photoPath ?? "", /^v1\/deliveryissue\//);
  const [issue] = await quoteIssues(q.id);
  assert.ok(issue.hasPhoto && !("photoPath" in issue));
  assert.equal(await issuePhoto(-1, id), null);
  assert.deepEqual((await issuePhoto(q.id, id))?.data, png);
});
