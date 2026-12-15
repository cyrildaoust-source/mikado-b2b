import test from "node:test";
import assert from "node:assert/strict";
import { autoLayout, freeSpot, titleHeight, type BoardItem } from "../app/domain/moodboard";

const overlap = (a: BoardItem, b: BoardItem) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

test("« Disposer automatiquement » garde les ajouts de l'architecte, sans chevauchement", () => {
  const extras: BoardItem[] = [
    { id: "m1", kind: "material", src: "https://cdn.shopify.com/a.jpg", ratio: 1, name: "Chêne", maker: "", reference: "", x: 0.5, y: 0.5, w: 0.12, h: 0.21 },
    { id: "m2", kind: "material", src: "https://cdn.shopify.com/b.jpg", ratio: 1, name: "Noyer", maker: "", reference: "", x: 0.5, y: 0.5, w: 0.12, h: 0.21 },
    { id: "c1", kind: "color", color: "#c9b79c", label: "", x: 0.5, y: 0.5, w: 0.08, h: 0.14 },
    { id: "p1", kind: "photo", src: "https://cdn.shopify.com/c.jpg", alt: "Ambiance", ratio: 1.5, x: 0.1, y: 0.1, w: 0.3, h: 0.3 },
    { id: "t1", kind: "text", text: "Ambiance chaude", style: "body", color: "#16181a", align: "left", x: 0.1, y: 0.1, w: 0.3, h: 0.08 },
  ];
  const photos = [1, 2, 3].map((n) => ({ src: `https://cdn.shopify.com/p${n}.jpg`, alt: `P${n}`, ratio: 1 }));
  const b = autoLayout("k", "Salon", "Projet", photos, "#ffffff", extras);
  for (const id of ["m1", "m2", "c1", "p1", "t1"]) assert.ok(b.itemsBackToFront.some((i) => i.id === id), id);
  assert.equal(b.itemsBackToFront.filter((i) => i.kind === "photo").length, 4);
  for (const [i, a] of b.itemsBackToFront.entries())
    for (const c of b.itemsBackToFront.slice(i + 1)) assert.ok(!overlap(a, c), `${a.id} / ${c.id}`);
  for (const i of b.itemsBackToFront) assert.ok(i.x >= 0 && i.y >= 0 && i.x + i.w <= 1 && i.y + i.h <= 1, i.id);
});

test("un nouvel élément prend une place libre, puis celle qui recouvre le moins", () => {
  const a = freeSpot([], 0.12, 0.21);
  assert.deepEqual(a, { x: 0.04, y: 0.04 });
  const b = freeSpot([{ ...a, w: 0.12, h: 0.21 }], 0.12, 0.21);
  assert.ok(b.x >= 0.16 || b.y >= 0.25);
  const full = freeSpot([{ x: 0, y: 0, w: 1, h: 1 }], 0.1, 0.1);
  assert.ok(full.x >= 0 && full.y >= 0);
});

test("un titre de page long ne passe pas sur la légende ni sur les photos", () => {
  const title = "Grand salon côté jardin avec cheminée et bibliothèque intégrée, côté rue et véranda";
  const b = autoLayout("k", title, "MD-2026-0003 · Rénovation", [{ src: "a", alt: "a", ratio: 1 }]);
  const [t, sub, photo] = b.itemsBackToFront;
  assert.ok(t.h > 0.09, "le cadre du titre grandit avec ses lignes");
  assert.ok(sub.y >= t.y + t.h - 1e-9, "la légende commence sous le titre");
  assert.ok(photo.y >= sub.y + sub.h, "les photos commencent sous la légende");
  assert.equal(titleHeight("Salon", 0.92), 0.09, "un titre court garde une ligne");
});
