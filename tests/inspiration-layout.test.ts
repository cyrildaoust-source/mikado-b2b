import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyLayout, extendLayout } from "../app/components/inspiration-layout";

const portrait = { width: 400, height: 600 };
const landscape = { width: 800, height: 300 };
const square = { width: 500, height: 500 };

test("le préchargement et la première image du lot suivant commencent dans la colonne la plus courte", () => {
  const first = extendLayout(emptyLayout(), [portrait, landscape, square, portrait]);
  const next = extendLayout(first.layout, [square]);

  assert.deepEqual(next.positions[0], first.ends[0]);
  assert.equal(first.ends[0]["--scene-x4"], 2);
  assert.equal(first.ends[0]["--scene-x3"], 3);
  assert.equal(first.ends[0]["--scene-x2"], 1);
});

test("une longue mosaïque reste identique quel que soit le découpage en lots, y compris les lots vides", () => {
  const photos = Array.from({ length: 264 }, (_, i) => [landscape, portrait, square, portrait, landscape][i % 5]);
  const full = extendLayout(emptyLayout(), photos);
  let layout = emptyLayout();
  const positions = [];

  for (let n = 0; n < photos.length; n += 17) {
    const current = extendLayout(layout, photos.slice(n, n + 17));
    positions.push(...current.positions);
    const empty = extendLayout(current.layout, []);

    assert.deepEqual(empty.ends, current.ends);
    layout = empty.layout;
  }

  assert.deepEqual(positions, full.positions);
  assert.deepEqual(layout, full.layout);
});
