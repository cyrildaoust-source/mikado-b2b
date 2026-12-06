import test from "node:test";
import assert from "node:assert/strict";
import { addRoom, emptyQuote, lineSchema, quoteSchema, quoteSections } from "../app/domain/quote";
import { addLineToState } from "../app/services/catalog-quote.server";

const line = lineSchema.parse({
  id: "gid://shopify/ProductVariant/1",
  name: "Vase Galet - Grès",
  sku: "V-1",
  detail: "",
  qty: 1,
  price: 6500,
  discount: 0,
  vatRate: 21,
});

test("« Ajouter une pièce » crée une pièce vide, sans produit", () => {
  const s = addRoom(emptyQuote(), "Terrasse", "t1");
  assert.equal(s.groups.length, 0);
  assert.deepEqual(
    quoteSections(s, { empty: true }).map((x) => [x.id, x.title, x.groups.length]),
    [["t1", "Terrasse", 0]],
  );
  // Le PDF et la page client ne montrent pas une pièce vide.
  assert.equal(quoteSections(s).length, 0);
  // La pièce vide passe la validation de l'enregistrement.
  assert.deepEqual(quoteSchema.parse(s).rooms, [{ id: "t1", title: "Terrasse" }]);
});

test("Une pièce vide qui reçoit un produit devient une pièce ordinaire", () => {
  const s = addRoom(emptyQuote(), "Terrasse", "t1");
  const filled = addLineToState(s, line, 1, { kind: "section", id: "t1" });
  // La pièce garde sa place dans la liste (ordre de création).
  assert.deepEqual(filled.rooms, [{ id: "t1", title: "Terrasse" }]);
  const [room] = quoteSections(filled, { empty: true });
  assert.equal(room.id, "t1");
  assert.equal(room.title, "Terrasse");
  assert.equal(room.groups.length, 1);
});

test("Un devis enregistré sans pièce vide se relit tel quel", () => {
  const s = quoteSchema.parse(emptyQuote());
  assert.equal(s.rooms, undefined);
});

test("Désignation : le tiret sépare le produit et ses options, une mesure garde sa barre", async () => {
  const { dashed } = await import("../app/domain/quote");
  assert.equal(dashed("Chaise Noma - Chêne / Noir"), "Chaise Noma - Chêne - Noir");
  assert.equal(dashed("Table Ø 80/120 cm"), "Table Ø 80/120 cm");
  assert.equal(dashed("Suspension Luce Cilindrica S2 - Default Title"), "Suspension Luce Cilindrica S2");
  assert.equal(dashed("Default Title"), "Default Title");
  const l = lineSchema.parse({ id: "x", name: "Lampe - Laiton / Grand", qty: 1, price: 100, discount: 0, vatRate: 21 });
  assert.equal(l.name, "Lampe - Laiton - Grand");
});

test("Les pièces gardent l'ordre de leur création, même remplies dans le désordre", () => {
  let s = addRoom(addRoom(addRoom(emptyQuote(), "Salon", "s"), "Cuisine", "c"), "Chambre", "ch");
  s = addLineToState(s, line, 1, { kind: "section", id: "ch" });
  s = addLineToState(s, { ...line, id: "gid://shopify/ProductVariant/2", sku: "V-2" }, 1, { kind: "section", id: "c" });
  assert.deepEqual(
    quoteSections(s, { empty: true }).map((x) => x.title),
    ["Salon", "Cuisine", "Chambre"],
  );
  // Le PDF ne montre que les pièces remplies, dans le même ordre.
  assert.deepEqual(quoteSections(s).map((x) => x.title), ["Cuisine", "Chambre"]);
});

test("Nom proposé d'un lot : les mots communs de ses produits, jamais le seul premier", async () => {
  const { lotName } = await import("../app/domain/quote");
  assert.equal(lotName([{ name: "Suspension Vertigo Ø 200 cm - Bronze" }]), "Suspension Vertigo Ø 200 cm - Bronze");
  assert.equal(
    lotName([
      { name: "Élément de canapé Develius Mellow EV8H méridienne gauche 119 × 150 cm - Tissu catégorie 3" },
      { name: "Élément de canapé Develius Mellow EV8G extrémité ouverte droite 119 × 97 cm - Tissu catégorie 3" },
    ]),
    "Élément de canapé Develius Mellow",
  );
  assert.equal(lotName([{ name: "Table Ø 80 cm - Chêne" }, { name: "Chaise Noma - Chêne" }]), "Lot de 2 produits");
});
