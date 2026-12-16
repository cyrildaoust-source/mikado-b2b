import test from "node:test";
import assert from "node:assert/strict";
import {
  autoLayout, firstRoomBoard, freeSpot, titleHeight, WHOLE_PROJECT,
  type BoardItem, type BoardSection,
} from "../app/domain/moodboard";

const overlap = (a: BoardItem, b: BoardItem) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

test("à l’ouverture la première pièce garde le cadrage des produits et des options", () => {
  const room: BoardSection = {
    key: "salon", title: "Salon", finishes: [],
    photos: [
      { src: "fauteuil", alt: "Fauteuil", tag: "produit", ratio: 0.6 },
      { src: "variante", alt: "Velours", tag: "alternative" },
      { src: "coussin", alt: "Coussin", tag: "option", ratio: 2 },
    ],
  };
  const sections = [{ ...room, key: WHOLE_PROJECT }, room];
  const first = firstRoomBoard(sections, [], "Appartement");
  assert.ok(first);
  const expected = autoLayout("salon", "Salon", "Appartement", [
    { src: "fauteuil", alt: "Fauteuil", ratio: 0.6 },
    { src: "coussin", alt: "Coussin", ratio: 2 },
  ]);
  const contents = (items: BoardItem[]) => items.map(({ id: _id, ...content }) => content);
  assert.equal(first.key, "salon");
  assert.deepEqual(contents(first.itemsBackToFront), contents(expected.itemsBackToFront));
  assert.equal(firstRoomBoard(sections, [{ ...first, itemsBackToFront: [] }], "Appartement"), null);
});

test("les images sans dimensions attendent la mesure du navigateur, sauf hors de la grille", () => {
  const room: BoardSection = {
    key: "bureau", title: "Bureau", finishes: [],
    photos: [{ src: "table", alt: "Table", tag: "produit" }],
  };
  assert.equal(firstRoomBoard([room], [], "Appartement"), null);
  for (let i = 0; i < 12; i++)
    room.photos.unshift({ src: String(i), alt: "Chaise", tag: "produit", ratio: 1 });
  const first = firstRoomBoard([room], [], "Appartement");
  assert.equal(first?.itemsBackToFront.filter((item) => item.kind === "photo").length, 12);
});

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
