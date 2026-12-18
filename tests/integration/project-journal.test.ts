import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import db from "../../app/db.server";
import {
  cancelJournalPlan,
  findJournalRequest,
  getJournalImage,
  listJournal,
  listJournalPlans,
  planJournalStep,
  projectJournal,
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
const conflict = (e: unknown) => e instanceof Response && e.status === 409;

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

test("préparer des étapes sans moodboard ne crée ni planche ni révision visible dans les exports", async () => {
  const { id } = await db.quote.create({ data: {
    shop: "journal.test", title: "Avant-projet", customer: "", state,
  } });
  const plan = { title: "Esquisse 01", requestId: randomUUID(), ownerId: null };
  assert.equal(await planJournalStep(id, plan), true);
  assert.equal(await planJournalStep(id, plan), false);
  await planJournalStep(id, { ...plan, requestId: randomUUID(), title: "Rendu 01" });
  const plans = await listJournalPlans(id);
  assert.deepEqual(plans.map((p) => p.title), ["Esquisse 01", "Rendu 01"]);
  assert.deepEqual(await projectJournal(id), { journal: [], plans });
  assert.deepEqual(await listJournal(id), []);
  assert.equal(await db.moodBoard.count({ where: { quoteId: id } }), 0);

  await cancelJournalPlan(id, plans[0].id, null);
  await cancelJournalPlan(id, plans[0].id, null);
  assert.equal(await planJournalStep(id, plan), false);
  assert.deepEqual(await listJournalPlans(id), [plans[1]]);
  await db.quote.delete({ where: { id } });
  assert.equal(await db.moodJournalPlan.count({ where: { quoteId: id } }), 0);
});

test("réaliser une étape retire uniquement son nom des prévisions de ce devis, même après un double envoi", async () => {
  const { id } = await project();
  const other = await project();
  const plan = { title: input.title, requestId: randomUUID(), ownerId: null };
  await planJournalStep(id, plan);
  await planJournalStep(other.id, plan);
  const [first] = await listJournalPlans(id);
  const next = { ...input, planId: first.id };
  await assert.rejects(saveJournalEntry(other.id, next, pages), conflict);
  await assert.rejects(cancelJournalPlan(other.id, first.id, null), conflict);
  await assert.rejects(saveJournalEntry(id, { ...next, title: "Autre étape" }, pages), conflict);
  await assert.rejects(saveJournalEntry(id, { ...next, revision: "autre" }, pages), conflict);
  await assert.rejects(saveJournalEntry(id, next, []), /vide/);
  assert.deepEqual(await projectJournal(id), { journal: [], plans: [first] });
  const [a, b] = await Promise.all([saveJournalEntry(id, next, pages), saveJournalEntry(id, next, pages)]);
  assert.deepEqual(a, b);
  assert.equal(a.title, plan.title);
  assert.equal(a.number, 1);
  assert.equal(a.pages.length, 2);
  assert.equal(await planJournalStep(id, plan), false);
  assert.deepEqual(await projectJournal(id), { journal: [a], plans: [] });
  assert.equal((await listJournalPlans(other.id)).length, 1);
  await assert.rejects(saveJournalEntry(id, { ...next, requestId: randomUUID() }, pages), conflict);
  assert.deepEqual(await listJournal(id), [a]);
});

test("l’orthographe normalisée empêche les doublons entre prévisions et étapes réalisées", async () => {
  const { id } = await project();
  const plan = { title: "Éclairage 01", requestId: randomUUID(), ownerId: null };
  const duplicate = { ...plan, requestId: randomUUID(), title: "  e\u0301CLAIRAGE   01 " };
  const results = await Promise.allSettled([planJournalStep(id, plan), planJournalStep(id, duplicate)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.some((r) => r.status === "rejected" && conflict(r.reason)));
  const [step] = await listJournalPlans(id);
  const snapshot = { ...input, title: step.title };
  await assert.rejects(saveJournalEntry(id, snapshot, pages), conflict);
  await saveJournalEntry(id, { ...snapshot, planId: step.id }, pages);
  await assert.rejects(planJournalStep(id, { ...plan, requestId: randomUUID() }), conflict);
  await assert.rejects(saveJournalEntry(id, { ...snapshot, title: plan.title, requestId: randomUUID() }, pages), conflict);
  assert.equal((await listJournal(id)).length, 1);
  assert.deepEqual(await listJournalPlans(id), []);
});

test("un devis transféré ou archivé garde sa liste d’étapes à venir intacte", async () => {
  const { id } = await project();
  await planJournalStep(id, input);
  const plans = await listJournalPlans(id);
  const planId = plans[0].id;
  for (const ownerId of [123, null]) {
    if (ownerId === null)
      await db.quote.update({ where: { id }, data: { status: "archived" } });
    await assert.rejects(planJournalStep(id, { ownerId, requestId: randomUUID(), title: "Rendu" }), conflict);
    await assert.rejects(cancelJournalPlan(id, planId, ownerId), conflict);
    await assert.rejects(saveJournalEntry(id, { ...input, ownerId, planId }, pages), conflict);
    assert.deepEqual(await projectJournal(id), { plans, journal: [] });
  }
});
