import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WHOLE_PROJECT,
  blankPage,
  duplicatePage,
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
