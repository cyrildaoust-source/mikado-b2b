import test from "node:test";
import assert from "node:assert/strict";
import {
  PAGE_H,
  PAGE_W,
  PAGE_MAX_ITEMS,
  STROKE_MAX_POINTS,
  encodePage,
  finishStroke,
  cleanTitle,
  displayTitle,
  inkBounds,
  inkHit,
  moveItem,
  parsePage,
  placePhoto,
  readPage,
  updatedLabel,
  type InkItem,
} from "../app/domain/carnet";

const line: InkItem = { t: "ink", id: "a", tool: "pen", color: "#1d1d1f", size: 4, pts: [0, 0, 0.5, 100, 0, 0.5] };

test("gomme : un trait se touche près de son tracé, pas loin", () => {
  assert.ok(inkHit(line, 50, 3, 2));
  assert.ok(!inkHit(line, 50, 20, 2));
  assert.ok(inkHit({ ...line, pts: [10, 10, 0.5] }, 12, 11, 2));
  assert.deepEqual(inkBounds(line), { x: -2, y: -2, w: 104, h: 4 });
  assert.deepEqual(moveItem(line, 5, 7).pts, [5, 7, 0.5, 105, 7, 0.5]);
});

test("un trait très long garde ses deux extrémités et leur pression après enregistrement", () => {
  const pts = Array.from({ length: STROKE_MAX_POINTS + 8 }, (_, i) => [i / 20, 2, i % 2 ? 0.9 : 0.1]).flat();
  const stroke = finishStroke({ ...line, pts });
  const raw = encodePage({ v: 1, paper: "blank", items: [stroke] });
  assert.ok(raw);
  const [saved] = parsePage(raw).items;
  assert.ok(saved.t === "ink");
  assert.deepEqual(saved.pts.slice(0, 3), pts.slice(0, 3));
  assert.deepEqual(saved.pts.slice(-3), pts.slice(-3));
});

test("une page pleine se relit et refuse le dépassement avant envoi", () => {
  const items = Array.from({ length: PAGE_MAX_ITEMS }, (_, i) => ({ ...line, id: String(i) }));
  const raw = encodePage({ v: 1, paper: "blank", items });
  assert.ok(raw);
  const saved = parsePage(raw);
  assert.equal(saved.items.length, PAGE_MAX_ITEMS);
  assert.equal(encodePage({ ...saved, items: [...saved.items, line] }), null);
  const long = { ...line, pts: Array.from({ length: 3 * STROKE_MAX_POINTS }, () => 0.5) };
  assert.equal(encodePage({ ...saved, items: Array.from({ length: 25 }, () => long) }), null);
});

test("photo posée : dans la page, proportions gardées", () => {
  const p = placePhoto(4000, 3000);
  assert.equal(p.w, 600);
  assert.equal(p.h, 450);
  const tall = placePhoto(1000, 4000);
  assert.ok(tall.h <= PAGE_H * 0.6 + 0.1 && tall.x + tall.w <= PAGE_W);
});

test("page : contenu vérifié, page illisible ouverte vide", () => {
  assert.throws(() => parsePage({ v: 1, paper: "blank", items: [{ t: "ink", id: "x", tool: "pen", color: "red", size: 3, pts: [1, 2, 3] }] }));
  assert.throws(() => parsePage("{"));
  assert.equal(parsePage({ v: 1, paper: "dots", items: [] }).paper, "dots");
  assert.deepEqual(readPage(""), { v: 1, paper: "blank", items: [] });
});

test("titre : choisi, sinon la date", () => {
  assert.equal(displayTitle("  Visite  ", new Date()), "Visite");
  assert.equal(displayTitle("", new Date("2026-12-10T10:00:00Z")), "Note du 10 décembre");
  assert.equal(cleanTitle("a\n  b"), "a b");
  const now = new Date("2026-12-10T15:00:00Z");
  assert.equal(updatedLabel(new Date("2026-12-10T14:55:00Z"), now), "il y a 5 min");
  assert.equal(updatedLabel(new Date("2026-12-09T10:00:00Z"), now), "hier");
});
