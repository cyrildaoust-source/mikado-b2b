import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BOARD_RATIO,
  autoLayout,
  fileName,
  keepInside,
  photoHeight,
  resize,
  sized,
  snapToGrid,
  stepSize,
} from "../app/domain/moodboard";
import { boardSchema } from "../app/domain/moodboard-schema";

const photos = (n: number, ratio = 1) =>
  Array.from({ length: n }, (_, i) => ({
    src: `https://cdn.shopify.com/s/files/p${i}.jpg`,
    alt: `Produit ${i}`,
    ratio,
  }));

test("la disposition automatique garde toutes les photos dans la planche", () => {
  for (const n of [1, 2, 3, 5, 8, 12, 20])
    for (const ratio of [0.5, 1, 1.5, 3]) {
      const b = autoLayout("s1", "Salon", "Projet", photos(n, ratio));
      const imgs = b.itemsBackToFront.filter((i) => i.kind === "photo");
      assert.equal(imgs.length, Math.min(n, 12));
      for (const i of imgs) {
        assert.ok(i.x >= 0 && i.y >= 0, `${n}/${ratio} dans la planche`);
        assert.ok(i.x + i.w <= 1.0001 && i.y + i.h <= 1.0001, `${n}/${ratio} ne dépasse pas`);
        assert.ok(Math.abs(i.h - photoHeight(i.w, ratio)) < 1e-9, "proportions gardées");
      }
      assert.ok(boardSchema.safeParse(b).success);
    }
});

test("une photo agrandie garde ses proportions", () => {
  const p = autoLayout("s", "T", "", photos(1, 1.5)).itemsBackToFront[1];
  const r = resize(p, 0.5, 0.1);
  assert.equal(r.w, 0.5);
  assert.ok(Math.abs(r.h - (0.5 * BOARD_RATIO) / 1.5) < 1e-9);
});

test("un élément ne sort pas entièrement de la planche", () => {
  const t = autoLayout("s", "T", "", []).itemsBackToFront[0];
  const out = keepInside({ ...t, x: 5, y: -5 });
  assert.ok(out.x <= 1 - out.w * 0.25 && out.y >= -out.h * 0.75);
});

test("seules les photos Shopify, de démonstration ou ajoutées sont admises", () => {
  const base = autoLayout("s", "T", "", photos(1)).itemsBackToFront[1];
  const ok = (src: string) => boardSchema.safeParse({ key: "s", itemsBackToFront: [{ ...base, src }] }).success;
  assert.ok(ok("https://cdn.shopify.com/s/files/x.jpg"));
  assert.ok(ok("upload:clx1234567890abcdef"));
  assert.ok(!ok("https://exemple.com/x.jpg"));
  assert.ok(!ok("javascript:alert(1)"));
});

test("noms de fichiers et tailles d'image", () => {
  assert.equal(fileName("MD-2026-0001", "mood board", "Séjour / cuisine"), "MD-2026-0001 mood board Sejour cuisine");
  assert.match(sized("https://cdn.shopify.com/a.jpg?v=1", 800), /width=800/);
  assert.equal(sized("upload:abc", 800), "upload:abc");
});

test("une matière accepte une texture CC0 Poly Haven et rien d'autre de ce site", async () => {
  const { textureUrl, TEXTURE_GROUPS } = await import("../app/domain/materials");
  const item = (src: string) => ({
    key: "s",
    itemsBackToFront: [{ id: "m1", kind: "material", src, ratio: 1, name: "Lin", maker: "Kvadrat", reference: "130", x: 0, y: 0, w: 0.1, h: 0.18 }],
  });
  for (const g of TEXTURE_GROUPS)
    for (const t of g.items) assert.ok(boardSchema.safeParse(item(textureUrl(t.id))).success, t.id);
  assert.ok(!boardSchema.safeParse(item("https://dl.polyhaven.org/file/ph-assets/HDRIs/x.exr")).success);
  assert.ok(!boardSchema.safeParse(item("https://www.dedar.com/tissu.jpg")).success);
});

test("constat 20 : la taille par pas garde le centre et les proportions", () => {
  const color = { id: "c1", kind: "color" as const, color: "#aabbcc", label: "", x: 0.4, y: 0.3, w: 0.2, h: 0.1, z: 1 };
  const big = stepSize(color, 1.5);
  assert.ok(Math.abs(big.w - 0.3) < 1e-9);
  assert.ok(Math.abs(big.x + big.w / 2 - 0.5) < 1e-9);
  assert.ok(Math.abs(big.y + big.h / 2 - 0.35) < 1e-9);
  const photo = { id: "p1", kind: "photo" as const, src: "https://cdn.shopify.com/s/files/a.jpg", ratio: 2, alt: "", x: 0.3, y: 0.3, w: 0.2, h: 0.1, z: 1 };
  const small = stepSize(photo, 0.5);
  assert.ok(Math.abs(small.h - photoHeight(small.w, photo.ratio)) < 1e-9);
  assert.ok(Math.abs(small.w - 0.1) < 1e-9);
  let tiny = color;
  for (let i = 0; i < 20; i++) tiny = stepSize(tiny, 0.5);
  assert.ok(tiny.w >= 0.04 && tiny.h >= 0.04);
});

test("constat 20 : l'alignement pose l'élément sur la grille de 5 %", () => {
  const color = { id: "c1", kind: "color" as const, color: "#aabbcc", label: "", x: 0.432, y: 0.118, w: 0.2, h: 0.1, z: 1 };
  const snapped = snapToGrid(color);
  assert.ok(Math.abs(snapped.x - 0.45) < 1e-9);
  assert.ok(Math.abs(snapped.y - 0.1) < 1e-9);
  assert.equal(snapped.w, 0.2);
});

test("source d'une photo : ajout, matière ou adresse", async () => {
  const { boardImagePath, libraryId, uploadId } = await import("../app/domain/moodboard");
  assert.equal(uploadId("upload:abc123def456"), "abc123def456");
  assert.equal(uploadId("library:abc"), null);
  assert.equal(libraryId("library:abc123def456"), "abc123def456");
  assert.equal(boardImagePath(7, "upload:abc", 800), "/app/quotes/7/moodboard/image/abc");
  assert.equal(boardImagePath(7, "library:abc", 240), "/app/matieres/image/abc?w=240");
  assert.equal(boardImagePath(7, "https://cdn.shopify.com/x.jpg", 240), null);
});
