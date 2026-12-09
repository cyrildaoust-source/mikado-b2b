import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BOARD_RATIO,
  applyCrop,
  frameRatio,
  itemSchema,
  replacePhoto,
  sourceRatio,
  visibleCrop,
  type MaterialItem,
  type PhotoItem,
} from "../app/domain/moodboard";

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);
const photo: PhotoItem = { id: "p", kind: "photo", src: "upload:abcdefghijkl", alt: "Salon", ratio: 4 / 3, x: 0.1, y: 0.1, w: 0.3, h: (0.3 * BOARD_RATIO) / (4 / 3) };

test("recadrage : le cadre prend les proportions gardées, la photo d'origine reste connue", () => {
  const c = applyCrop(photo, { x: 0, y: 0.125, w: 1, h: 0.75 });
  close(c.ratio, 16 / 9);
  close(frameRatio(c), 16 / 9);
  close(sourceRatio(c), 4 / 3);
  close(c.w, 0.3);
  // Photo entière : plus de recadrage enregistré.
  assert.equal(applyCrop(c, { x: 0, y: 0, w: 1, h: 1 }).crop, undefined);
  close(applyCrop(c, { x: 0, y: 0, w: 1, h: 1 }).ratio, 4 / 3);
});

test("un échantillon étiré montre la partie recadrée sans la déformer", () => {
  // Photo carrée dans un cadre deux fois plus large que haut : bande centrale.
  const v = visibleCrop({ x: 0, y: 0, w: 1, h: 1 }, 2, 1);
  close(v.w, 1);
  close(v.h, 0.5);
  close(v.y, 0.25);
});

test("remplacer une photo garde le cadre : place et taille", () => {
  const r = replacePhoto(photo, { src: "upload:zyxwvutsrqpo", ratio: 1, alt: "Lin" });
  assert.equal(r.src, "upload:zyxwvutsrqpo");
  assert.deepEqual([r.x, r.y, r.w, r.h], [photo.x, photo.y, photo.w, photo.h]);
  close(r.ratio, frameRatio(photo));
  // Photo carrée dans un cadre 4:3 : recadrée au centre en hauteur.
  close(r.crop!.h, 0.75);
  const m: MaterialItem = { id: "m", kind: "material", src: "upload:abcdefghijkl", ratio: 1, name: "Ma note", maker: "", reference: "", x: 0, y: 0, w: 0.1, h: 0.1 * BOARD_RATIO };
  assert.equal(replacePhoto(m, { src: "upload:zyxwvutsrqpo", ratio: 1.5 }).name, "Ma note");
  assert.equal(replacePhoto(m, { src: "upload:zyxwvutsrqpo", ratio: 1.5, name: "Hallingdal 65", maker: "Kvadrat", reference: "130" }).maker, "Kvadrat");
});

test("le recadrage est enregistré avec la planche", () => {
  const parsed = itemSchema.parse({ ...photo, crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } });
  assert.deepEqual(parsed.kind === "photo" && parsed.crop, { x: 0.1, y: 0.1, w: 0.5, h: 0.5 });
  assert.throws(() => itemSchema.parse({ ...photo, crop: { x: 0, y: 0, w: 2, h: 1 } }));
});
