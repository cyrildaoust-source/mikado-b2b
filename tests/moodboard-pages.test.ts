import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WHOLE_PROJECT,
  blankPage,
  duplicatePage,
  moodSchema,
  projectPages,
  roomOf,
  roomPages,
  type Board,
} from "../app/domain/moodboard";

const page = (key: string, room?: string): Board => {
  const board: Board = { key, background: "#ffffff", items: [] };
  if (room) board.room = room;
  return board;
};

test("une pièce a plusieurs pages, dans l'ordre", () => {
  const boards = [page("salon"), page("sam"), page("salon#pb", "salon"), page("salon#pc", "salon")];
  assert.deepEqual(roomPages(boards, "salon").map((b) => b.key), ["salon", "salon#pb", "salon#pc"]);
  assert.equal(roomOf(boards[2]), "salon");
  // Page enregistrée sans `room` (ancienne version de l'outil) : la clé suffit.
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
  assert.equal(b.items[0].kind === "text" && b.items[0].text, "Salon");
  const c = duplicatePage({ ...b, key: "salon", room: undefined });
  assert.equal(c.room, "salon");
  assert.notEqual(c.items[0].id, b.items[0].id);
  // Les pages s'enregistrent avec leur pièce.
  assert.equal(moodSchema.parse({ boards: [b] }).boards[0].room, "salon");
});
