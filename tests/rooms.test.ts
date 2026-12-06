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
  assert.equal(filled.rooms, undefined);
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
