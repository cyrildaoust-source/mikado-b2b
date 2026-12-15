import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote } from "../../app/domain/quote";
import { emptyPage, readPage } from "../../app/domain/carnet";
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
  listNotebooks,
  photoToMoodBoard,
  restorePage,
  savePage,
  type Who,
} from "../../app/services/carnets.server";

const shop = "carnets-test.myshopify.com";
// JPEG minimal de 1 × 1 px.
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

  // Bob ne voit ni ne modifie le carnet d'Anne.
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
  // Un autre appareil avec l'ancienne version n'écrase rien.
  await assert.rejects(savePage(anne, n.id, nb.pages[0].id, 0, emptyPage()), /autre appareil/);
  // Une photo inconnue, un trait mal formé : refusés.
  await assert.rejects(
    savePage(anne, n.id, nb.pages[0].id, 1, { ...page, items: [{ ...page.items[2], file: "inconnu" }] }),
    /n'existe plus/,
  );
  await assert.rejects(
    savePage(anne, n.id, nb.pages[0].id, 1, { ...page, items: [{ ...page.items[0], pts: [1, 2] }] }),
    /illisible/,
  );
  // Une photo posée sur une page ne se supprime pas en douce.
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

  // Rattaché à un devis d'Anne : visible de qui voit le devis ; pas à celui de Bob.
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

  // Le devis supprimé pour de bon laisse le carnet, sans projet.
  await db.quote.delete({ where: { id: q.id } });
  assert.equal((await getNotebook(anne, n.id)).quote, null);
  // Le compte Mikado Deco ne lit pas une note libre.
  await assert.rejects(getNotebook(admin, n.id));
  assert.ok(await getFile(anne, n.id, photo.id));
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
  // Les anciennes notes restent en base, intactes.
  assert.equal(await db.projectNote.count({ where: { quoteId: q.id } }), 1);
  assert.equal(readPage("pas du json").items.length, 0);
});
