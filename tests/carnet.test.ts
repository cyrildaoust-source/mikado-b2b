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
  isBlank,
  photoIds,
  displayTitle,
  inkBounds,
  inkHit,
  moveItem,
  photoSize,
  placePhoto,
  restoreDraftItem,
  updatedLabel,
  type InkItem,
} from "../app/domain/carnet";
import { parsePage, readPage } from "../app/domain/carnet-schema";

test("Excalidraw : les éléments restent modifiables et les anciennes pages lisibles", () => {
  const rectangle = { id: "box", type: "rectangle", x: 8, y: 1, width: 100, height: 50, groupIds: ["a"] };
  const image = { ...rectangle, id: "img", type: "image", fileId: "private-photo" };
  const scene = { elements: [rectangle, image], viewBackgroundColor: "#ffffff", gridModeEnabled: false };
  const content = { v: 1, paper: "blank", items: [], scene };
  const page = parsePage(JSON.stringify(content));

  assert.deepEqual(page, content);
  assert.deepEqual(photoIds(page), ["private-photo"]);
  assert.equal(isBlank(page), false);

  for (const change of [{ fileId: "../other" }, { link: "javascript:alert(1)" }, { type: "iframe" }])
    assert.throws(() => parsePage({ ...content, scene: { ...scene, elements: [{ ...image, ...change }] } }));

  const ink = { t: "ink", id: "a", tool: "pen", color: "#1d1d1f", size: 4, pts: [0, 0, 0.5, 100, 0, 0.5] };

  assert.deepEqual(parsePage({ v: 1, paper: "dots", items: [ink] }).items, [ink]);
});

const line: InkItem = { t: "ink", id: "a", tool: "pen", color: "#1d1d1f", size: 4, pts: [0, 0, 0.5, 100, 0, 0.5] };

test("gomme : un trait se touche près de son tracé, pas loin", () => {
  assert.ok(inkHit(line, 50, 3, 2));
  assert.ok(!inkHit(line, 50, 20, 2));
  assert.ok(inkHit({ ...line, pts: [10, 10, 0.5] }, 12, 11, 2));
  assert.deepEqual(inkBounds(line), { x: -3.2, y: -3.2, w: 106.4, h: 6.4 });
  assert.deepEqual(inkBounds({ ...line, tool: "marker" }), { x: -2, y: -2, w: 104, h: 4 });
  assert.deepEqual(moveItem(line, 5, 7).pts, [5, 7, 0.5, 105, 7, 0.5]);
});

test("gomme rapide : traverser un trait ou un point entre deux relevés suffit", () => {
  assert.ok(inkHit(line, 50, 25, 9, 50, -25));
  assert.ok(inkHit(line, 110, 25, 9, 110, -25));
  assert.ok(!inkHit(line, 113, 25, 9, 113, -25));
  assert.ok(!inkHit(line, 150, 0, 9, 120, 0));
  assert.ok(inkHit({ ...line, pts: [50, 0, 0.5] }, 80, 30, 2, 20, -30));
});

test("la gomme atteint le bord visible du trait épais sous forte pression", () => {
  const heavy: InkItem = { ...line, size: 9, pr: true, pts: [0, 0, 1, 100, 0, 1] };
  assert.ok(inkBounds(heavy).y <= -10);
  assert.ok(inkHit(heavy, 50, 10, 0));
  assert.ok(!inkHit(heavy, 50, 14, 0));
  assert.ok(inkHit({ ...heavy, pr: false }, 50, 9, 4));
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

test("réduire un panorama ou agrandir un plan vertical préserve les proportions et la sauvegarde", () => {
  const panorama = photoSize(600, 200, 40);
  const vertical = photoSize(100, 400, 2000);
  assert.deepEqual(panorama, { w: 60, h: 20 });
  assert.deepEqual(vertical, { w: PAGE_H, h: 4 * PAGE_H });
  assert.deepEqual(photoSize(600, 200, 9000), { w: 4 * PAGE_W, h: 1333.3 });

  const items = [panorama, vertical, placePhoto(4000, 100), placePhoto(100, 5000)].map(({ w, h }, i) => ({
    t: "photo" as const, id: String(i), file: "plan", x: 0, y: 0, w, h,
  }));

  const saved = encodePage({ v: 1, paper: "blank", items });
  assert.ok(saved);
  assert.deepEqual(parsePage(saved).items, items);
});

test("un ancien brouillon avec photo trop petite se synchronise sans perdre les annotations", () => {
  const old = { t: "photo" as const, id: "p", file: "plan", x: 42, y: 67, w: 40, h: 13.3 };
  const draft = { v: 1 as const, paper: "blank" as const, items: [old, line] };
  assert.throws(() => parsePage(draft));
  const items = draft.items.map(restoreDraftItem);
  const saved = encodePage({ ...draft, items });
  assert.ok(saved);
  assert.deepEqual(parsePage(saved).items, [{ ...old, w: 60.2, h: 20 }, line]);
  assert.deepEqual(items.map(restoreDraftItem), items);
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
