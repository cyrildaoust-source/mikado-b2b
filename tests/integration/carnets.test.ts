import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote } from "../../app/domain/quote";
import { emptyPage } from "../../app/domain/carnet";
import { readPage } from "../../app/domain/carnet-schema";
import { createQuote } from "../../app/services/quotes.server";
import {
  addFile,
  addPage,
  attachNotebook,
  createNotebook,
  deleteFile,
  deletePage,
  getFile,
  getNotebook,
  importLegacy,
  keepBothPages,
  listNotebooks,
  photoToMoodBoard,
  restorePage,
  savePage,
  type Who,
} from "../../app/services/carnets.server";

const shop = "carnets-test.myshopify.com";
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);

async function architect(name: string) {
  const u = await db.user.create({
    data: { email: `${name}-${Date.now()}-${Math.random()}@carnet.test`, name, role: "architect" },
  });
  return { userId: u.id, owners: [u.id], admin: false } satisfies Who;
}

test("carnet libre : sans projet, pages, photos, puis rattaché à un devis", async () => {
  const anne = await architect("Anne");
  const bob = await architect("Bob");
  const n = await createNotebook(anne, { shop });
  let nb = await getNotebook(anne, n.id);
  assert.equal(nb.quote, null);
  assert.equal(nb.pages.length, 1);

  await assert.rejects(getNotebook(bob, n.id));
  await assert.rejects(savePage(bob, n.id, nb.pages[0].id, 0, emptyPage()));
  assert.equal((await listNotebooks(bob)).length, 0);

  const photo = await addFile(anne, n.id, new File([JPEG], "mur.jpg", { type: "image/jpeg" }));
  assert.equal(photo.kind, "photo");
  const page = {
    v: 1,
    paper: "grid",
    items: [
      { t: "ink", id: "a1", tool: "pen", color: "#1d1d1f", size: 5, pr: true, pts: [10, 10, 0.5, 20, 30, 0.6] },
      { t: "text", id: "t1", x: 50, y: 60, w: 400, size: 28, color: "#1a3f8e", text: "Mur : 4,20 m" },
      { t: "photo", id: "p1", file: photo.id, x: 100, y: 200, w: 600, h: 450 },
    ],
  };
  const saved = await savePage(anne, n.id, nb.pages[0].id, 0, page);
  assert.equal(saved.version, 1);
  await assert.rejects(savePage(anne, n.id, nb.pages[0].id, 0, emptyPage()), /autre appareil/);
  await assert.rejects(
    savePage(anne, n.id, nb.pages[0].id, 1, { ...page, items: [{ ...page.items[2], file: "inconnu" }] }),
    /n'existe plus/,
  );
  await assert.rejects(
    savePage(anne, n.id, nb.pages[0].id, 1, { ...page, items: [{ ...page.items[0], pts: [1, 2] }] }),
    /illisible/,
  );
  await assert.rejects(deleteFile(anne, n.id, photo.id), /encore sur une page/);

  const second = await addPage(anne, n.id, null, "lines");
  const first = await addPage(anne, n.id, nb.pages[0].id, "blank");
  nb = await getNotebook(anne, n.id);
  assert.deepEqual(nb.pages.map((p) => p.id), [nb.pages[0].id, first.id, second.id]);
  assert.equal(nb.pages[0].content.paper, "grid");
  assert.equal(nb.pages[2].content.paper, "lines");
  // Page supprimée puis remise par « Annuler » : même place, même identifiant.
  const kept = { ...emptyPage("dots"), items: [] };
  await deletePage(anne, n.id, first.id);
  assert.equal((await getNotebook(anne, n.id)).pages.length, 2);
  await assert.rejects(restorePage(bob, n.id, first.id, 1, kept));
  const back = await restorePage(anne, n.id, first.id, 1, kept);
  assert.deepEqual([back.id, back.index, back.version], [first.id, 1, 0]);
  nb = await getNotebook(anne, n.id);
  assert.deepEqual(nb.pages.map((p) => p.id), [nb.pages[0].id, first.id, second.id]);
  assert.equal(nb.pages[1].content.paper, "dots");
  await assert.rejects(restorePage(anne, n.id, first.id, 1, kept), /existe déjà/);
  await deletePage(anne, n.id, first.id);
  assert.equal((await getNotebook(anne, n.id)).pages.length, 2);

  const q = await createQuote(shop, { ...emptyQuote(), project: "Villa" }, anne.userId);
  const qb = await createQuote(shop, { ...emptyQuote(), project: "Autre" }, bob.userId);
  await assert.rejects(attachNotebook(anne, n.id, qb.id, shop), /pas accessible/);
  await attachNotebook(anne, n.id, q.id, shop);
  assert.equal((await listNotebooks(anne, { quoteId: q.id })).length, 1);
  assert.equal((await listNotebooks(anne, { unattached: true })).length, 0);
  const admin: Who = { userId: 999_999, owners: [999_999], admin: true };
  assert.equal((await getNotebook(admin, n.id)).id, n.id);
  await photoToMoodBoard(anne, n.id, photo.id, shop);
  assert.equal(await db.moodImage.count({ where: { quoteId: q.id } }), 1);

  await db.quote.delete({ where: { id: q.id } });
  assert.equal((await getNotebook(anne, n.id)).quote, null);
  await assert.rejects(getNotebook(admin, n.id));
  assert.ok(await getFile(anne, n.id, photo.id));
});

test("réponses perdues : la reprise ne double ni l'enregistrement ni la copie et respecte une retouche", async () => {
  const anne = await architect("Anne");
  const bob = await architect("Bob");
  const { id } = await createNotebook(anne, { shop });
  const [original] = (await getNotebook(anne, id)).pages;
  const grid = emptyPage("grid");
  const dots = emptyPage("dots");
  const saved = await savePage(anne, id, original.id, original.version, grid);
  assert.deepEqual(await savePage(anne, id, original.id, original.version, grid), saved);
  await assert.rejects(savePage(anne, id, original.id, original.version, dots), /autre appareil/);

  const copy = "copiedpage01234567890123456789";
  await assert.rejects(restorePage(bob, id, copy, 1, dots, true));
  const created = await restorePage(anne, id, copy, 1, dots, true);
  assert.deepEqual(await restorePage(anne, id, copy, 1, dots, true), created);
  await savePage(anne, id, copy, created.version, emptyPage("lines"));
  await assert.rejects(restorePage(anne, id, copy, 1, dots, true), /existe déjà/);
  const notebook = await getNotebook(anne, id);
  assert.deepEqual(notebook.pages.map((p) => p.content.paper), ["grid", "lines"]);
});

test("conflit de carnet : conserver les deux versions sans toucher à la page d'origine", async () => {
  const anne = await architect("Anne");
  const bob = await architect("Bob");
  const { id } = await createNotebook(anne, { shop });
  const first = (await getNotebook(anne, id)).pages[0];
  const page = await addPage(anne, id, null, "blank");
  await deletePage(anne, id, first.id);
  const original = emptyPage("grid");
  const local = emptyPage("lines");
  await savePage(anne, id, page.id, 0, original);
  await assert.rejects(savePage(anne, id, page.id, 0, local), /autre appareil/);
  await assert.rejects(keepBothPages(bob, id, page.id, local));
  await assert.rejects(keepBothPages(anne, id, first.id, local), /supprimée/);
  await assert.rejects(keepBothPages(anne, id, page.id, { ...local, items: [{}] }), /illisible/);
  const kept = await keepBothPages(anne, id, page.id, local);
  assert.deepEqual(kept.original, { id: page.id, version: 1, content: original });
  assert.deepEqual((await getNotebook(anne, id)).pages, [
    kept.original,
    { id: kept.copy.id, version: 0, content: local },
  ]);
});

test("copie après conflit : une réponse perdue ne duplique pas la page et la reprise relit l'original", async () => {
  const anne = await architect("Anne");
  const { id } = await createNotebook(anne, { shop });
  const [first] = (await getNotebook(anne, id)).pages;
  const last = await addPage(anne, id, null, "lines");
  const copyId = "conflictcopypage0123456789";
  const draft = emptyPage("dots");
  const kept = await keepBothPages(anne, id, first.id, draft, copyId);
  assert.deepEqual(kept.copy, { id: copyId, version: 0, index: 1 });
  const newer = emptyPage("grid");
  await savePage(anne, id, first.id, first.version, newer);
  const retry = await keepBothPages(anne, id, first.id, draft, copyId);
  assert.deepEqual(retry.copy, kept.copy);
  assert.deepEqual(retry.original, { id: first.id, version: first.version + 1, content: newer });
  await assert.rejects(keepBothPages(anne, id, first.id, draft, first.id), /inconnue/);
  await savePage(anne, id, copyId, 0, emptyPage("blank"));
  await assert.rejects(keepBothPages(anne, id, first.id, draft, copyId), /existe déjà/);
  assert.deepEqual((await getNotebook(anne, id)).pages.map((p) => p.id), [first.id, copyId, last.id]);
});

test("ancien carnet du devis : recopié une fois dans un carnet rattaché", async () => {
  const anne = await architect("Claire");
  const q = await createQuote(shop, { ...emptyQuote(), project: "Loft" }, anne.userId);
  const note = await db.projectNote.create({ data: { quoteId: q.id, text: "Plafond 2,80 m", room: "Salon" } });
  await db.projectNoteFile.create({
    data: { noteId: note.id, quoteId: q.id, kind: "photo", mime: "image/jpeg", name: "a.jpg", size: JPEG.length, data: JPEG, width: 4, height: 3 },
  });
  await db.projectNoteFile.create({
    data: { noteId: note.id, quoteId: q.id, kind: "file", mime: "application/pdf", name: "plan.pdf", size: 4, data: Buffer.from("%PDF"), width: null, height: null },
  });
  assert.equal(await importLegacy(anne, shop), 1);
  assert.equal(await importLegacy(anne, shop), 0);
  const [card] = await listNotebooks(anne, { quoteId: q.id });
  const nb = await getNotebook(anne, card.id);
  assert.equal(nb.files.length, 2);
  const items = nb.pages[0].content.items;
  assert.ok(items.some((i) => i.t === "text" && i.text === "Plafond 2,80 m"));
  assert.ok(items.some((i) => i.t === "text" && i.text.includes("Salon")));
  const photo = items.find((i) => i.t === "photo");
  assert.ok(photo && nb.files.some((f) => f.id === photo.file));
  assert.equal(await db.projectNote.count({ where: { quoteId: q.id } }), 1);
  assert.equal(readPage("pas du json").items.length, 0);
});

test("Excalidraw : scène éditable, accès privé, photos du carnet et conflits", async () => {
  const who = await architect("Lina");
  const other = await architect("Max");
  const { id } = await createNotebook(who, { shop });
  const foreign = await createNotebook(other, { shop });
  const { pages: [page] } = await getNotebook(who, id);
  const local = await addFile(who, id, new File([JPEG], "bureau.jpg", { type: "image/jpeg" }));
  const external = await addFile(other, foreign.id, new File([JPEG], "mur.jpg", { type: "image/jpeg" }));
  const board = (fileId: string) => ({
    ...emptyPage(),
    scene: {
      elements: [
        { id: "shape", type: "rectangle", width: 10, height: 10, x: -10, y: 120, angle: 0.6 },
        { id: "picture", type: "image", width: 46, height: 64, x: 8, y: 22, fileId },
      ],
      viewBackgroundColor: "#fff",
      gridModeEnabled: false,
    },
  });
  const save = (user: Who, fileId: string) => savePage(user, id, page.id, page.version, board(fileId));
  await assert.rejects(save(who, external.id), /photo/);
  await assert.rejects(save(other, local.id));
  const saved = await save(who, local.id);
  // Une réponse perdue permet de rejouer le même enregistrement. Une
  // modification concurrente, elle, doit laisser la version en base intacte.
  assert.deepEqual(await save(who, local.id), saved);
  const changed = board(local.id);
  changed.scene.elements[0].x += 10;
  await assert.rejects(savePage(who, id, page.id, page.version, changed), /autre appareil/);
  await assert.rejects(deleteFile(who, id, local.id));
  assert.deepEqual((await getNotebook(who, id)).pages[0].content, board(local.id));
  assert.deepEqual((await listNotebooks(who))[0].cover.scene?.elements, []);
});
