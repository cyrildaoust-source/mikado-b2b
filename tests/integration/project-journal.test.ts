import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import db from "../../app/db.server";
import {
  findJournalRequest,
  getJournalImage,
  listJournal,
  saveJournalEntry,
} from "../../app/services/project-journal.server";
import { storage } from "../supabase-storage";

const state = JSON.stringify({ project: "Appartement" });
const mood = JSON.stringify({ boards: [{ key: "salon" }, { key: "cuisine" }] });
const input = {
  title: "Esquisse 01",
  changes: "Îlot déplacé",
  requestId: randomUUID(),
  quoteState: state,
  ownerId: null,
  revision: createHash("sha256").update(mood).digest("hex"),
};
const pages = [
  { title: "Salon", data: Buffer.from([255, 216, 1, 255, 217]) },
  { title: "Cuisine", data: Buffer.from([255, 216, 2, 255, 217]) },
];

function project() {
  return db.quote.create({
    data: {
      shop: "journal.test",
      title: "Journal",
      customer: "",
      state,
      moodBoard: { create: { state: mood } },
    },
  });
}

test("les planches d’une étape sont privées et restent intactes après la suppression des originaux", async (t) => {
  const http = storage(t);
  const { id } = await project();
  const other = await project();
  assert.deepEqual(await listJournal(id), []);
  const first = await saveJournalEntry(id, input, pages);
  assert.deepEqual(first, {
    id: first.id,
    title: input.title,
    number: 1,
    changes: input.changes,
    createdAt: new Date(first.createdAt).toISOString(),
    pages: ["Salon", "Cuisine"],
  });
  const page = await db.moodJournalPage.findFirstOrThrow({ where: { entryId: first.id } });
  assert.equal(page.data, null);
  assert.match(page.dataPath ?? "", /^v1\/moodjournalpage\//);
  await db.moodBoard.delete({ where: { quoteId: id } });
  await db.quote.update({ where: { id }, data: { state: "{}", status: "archived" } });

  const calls = http.mock.callCount();
  assert.deepEqual(await listJournal(id), [first]);
  assert.deepEqual(await listJournal(other.id), []);
  assert.deepEqual(await findJournalRequest(id, input.requestId), first);
  assert.equal(await findJournalRequest(other.id, input.requestId), null);
  assert.equal(await getJournalImage(other.id, first.id, 0), null);
  assert.equal(await getJournalImage(id, first.id, 2), null);
  assert.equal(http.mock.callCount(), calls);
  for (const [index, original] of pages.entries()) {
    assert.deepEqual(await getJournalImage(id, first.id, index), new Uint8Array(original.data));
  }

  await db.quote.delete({ where: { id } });
  assert.deepEqual(await listJournal(id), []);
  assert.equal(await db.moodJournalPage.count({ where: { entryId: first.id } }), 0);
});

test("deux envois simultanés d’une même étape ne consomment qu’un numéro dans ce devis", async () => {
  const { id } = await project();
  const [a, b] = await Promise.all([saveJournalEntry(id, input, pages), saveJournalEntry(id, input, pages)]);
  assert.deepEqual(a, b);
  assert.deepEqual(await getJournalImage(id, a.id, 1), new Uint8Array(pages[1].data));
  await Promise.all(["Plan 3D", "Rendu"].map((title) =>
    saveJournalEntry(id, { ...input, title, requestId: randomUUID() }, pages),
  ));
  assert.deepEqual((await listJournal(id)).map((row) => row.number), [1, 2, 3]);
  const other = await project();
  const another = await saveJournalEntry(other.id, input, pages);
  assert.equal(another.number, 1);
  assert.notEqual(another.id, a.id);
});

test("un rendu obsolète ou incomplet ne crée aucune étape", async () => {
  const { id } = await project();
  const conflict = (e: unknown) => e instanceof Response && e.status === 409;
  await assert.rejects(saveJournalEntry(id, input, []), /vide/);
  await assert.rejects(saveJournalEntry(id, { ...input, ownerId: 456 }, pages), conflict);
  await assert.rejects(saveJournalEntry(id, { ...input, quoteState: "{}" }, pages), conflict);
  await db.moodBoard.update({ where: { quoteId: id }, data: { state: "{}" } });
  await assert.rejects(saveJournalEntry(id, input, pages), conflict);
  await db.moodBoard.update({ where: { quoteId: id }, data: { state: mood } });
  await db.quote.update({ where: { id }, data: { status: "archived" } });
  await assert.rejects(saveJournalEntry(id, input, pages), conflict);
  assert.deepEqual(await listJournal(id), []);
});
