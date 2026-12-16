import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WHOLE_PROJECT,
  blankPage,
  duplicatePage,
  mergePages,
  projectPages,
  roomOf,
  restack,
  roomPages,
  type Board,
  type BoardItem,
} from "../app/domain/moodboard";
import { moodSchema } from "../app/domain/moodboard-schema";

const swatch = (id: string): BoardItem => ({ id, kind: "color", x: 0, y: 0, w: 0.1, h: 0.1, color: "#000000", label: "" });

const page = (key: string, room?: string): Board => {
  const board: Board = { key, background: "#ffffff", itemsBackToFront: [] };
  if (room) board.room = room;
  return board;
};

test("une pièce a plusieurs pages, dans l'ordre", () => {
  const boards = [page("salon"), page("sam"), page("salon#pb", "salon"), page("salon#pc", "salon")];
  assert.deepEqual(roomPages(boards, "salon").map((b) => b.key), ["salon", "salon#pb", "salon#pc"]);
  assert.equal(roomOf(boards[2]), "salon");
  assert.equal(roomOf(page("legacy:Séjour#pm1x2")), "legacy:Séjour");
  assert.equal(roomOf(page("legacy:Séjour")), "legacy:Séjour");
});

test("« Tout le projet » reprend les pages des pièces, pas l'ancienne planche d'ensemble", () => {
  const boards = [page(WHOLE_PROJECT), page("sam"), page("salon"), page("salon#pb", "salon")];
  assert.deepEqual(
    projectPages(boards, [WHOLE_PROJECT, "salon", "sam"]).map((b) => b.key),
    ["salon", "salon#pb", "sam"],
  );
});

test("nouvelle page et copie : rattachées à la pièce, identifiants neufs", () => {
  const b = blankPage("salon", "Salon");
  assert.equal(b.room, "salon");
  assert.ok(b.key.startsWith("salon#p"));
  assert.equal(b.itemsBackToFront[0].kind === "text" && b.itemsBackToFront[0].text, "Salon");
  const c = duplicatePage({ ...b, key: "salon", room: undefined });
  assert.equal(c.room, "salon");
  assert.notEqual(c.itemsBackToFront[0].id, b.itemsBackToFront[0].id);
  assert.equal(moodSchema.parse({ boards: [b] }).boards[0].room, "salon");
});

test("les éléments vont de l'arrière vers l'avant : le premier plan est le dernier du tableau", () => {
  const items = [swatch("a"), swatch("b"), swatch("c")];
  assert.deepEqual(restack(items, "a", "front").map((i) => i.id), ["b", "c", "a"]);
  assert.deepEqual(restack(items, "c", "back").map((i) => i.id), ["c", "a", "b"]);
  assert.deepEqual(restack(items, "inconnu", "front").map((i) => i.id), ["a", "b", "c"]);
});

test("deux onglets : les modifications de pages distinctes et l'ordre des ajouts sont conservés", () => {
  const salon = page("salon"), chambre = page("chambre");
  const here = { ...salon, itemsBackToFront: [swatch("a")] };
  const there = { ...chambre, itemsBackToFront: [swatch("b")] };
  const extra = blankPage("salon", "Variante");
  const merged = mergePages([salon, chambre], [here, extra, chambre], [salon, there]);
  assert.deepEqual(merged.boards, [here, extra, there]);
  assert.equal(merged.copies.size, 0);
});

test("deux versions de la même page restent consultables après un conflit", () => {
  const salon = page("salon");
  const here = { ...salon, background: "#2b2e31" };
  const there = { ...salon, itemsBackToFront: [swatch("b")] };
  const merged = mergePages([salon], [here], [there]);
  assert.equal(merged.boards.length, 2);
  assert.deepEqual(merged.boards[0], there);
  assert.equal(merged.boards[1].key, merged.copies.get("salon"));
  assert.equal(roomOf(merged.boards[1]), "salon");
  assert.equal(merged.boards[1].background, here.background);
  assert.deepEqual(moodSchema.parse({ boards: merged.boards }).boards, merged.boards);
});

test("une suppression s'applique sauf si l'autre onglet a entre-temps modifié la page", () => {
  const base = blankPage("salon", "Variante");
  const edited = { ...base, background: "#2b2e31" };
  assert.deepEqual(mergePages([base], [], [base]).boards, []);
  assert.deepEqual(mergePages([base], [base], []).boards, []);
  for (const merged of [mergePages([base], [], [edited]), mergePages([base], [edited], [])]) {
    assert.deepEqual(merged.boards, [edited]);
    assert.equal(merged.restored, true);
  }
});

test("deux premières ouvertures créant le même contenu ne le dupliquent pas", () => {
  const here = { ...page("salon"), itemsBackToFront: [swatch("a")] };
  const there = { ...page("salon"), itemsBackToFront: [swatch("b")] };
  assert.deepEqual(mergePages([], [here], [there]).boards, [here]);
});

test("un ordre de propriétés différent ne crée pas de copie, un autre ordre des calques en crée une", () => {
  const first = swatch("a");
  const second = { ...swatch("b"), x: 0.3 };
  const here = { ...page("salon"), itemsBackToFront: [first, second] };
  const { x, ...rest } = first;
  const there = { ...page("salon"), itemsBackToFront: [{ ...rest, x }, second] };
  assert.deepEqual(mergePages([], [here], [there]).boards, [here]);
  there.itemsBackToFront.reverse();
  assert.equal(mergePages([], [here], [there]).boards.length, 2);
});
