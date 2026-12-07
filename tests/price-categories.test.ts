import { test } from "node:test";
import assert from "node:assert/strict";
import { categoryOf, splitPriceCategories } from "../app/domain/price-categories";
import { demoProducts } from "../app/services/catalog.server";

const EV1 =
  "Module EV1A, patins feutre. Essai EN 16139 niveau 2. Revêtements par catégorie de prix : Tissu catégorie 1 : Grain, Hot Madison, Re-wool, Remix. Tissu catégorie 2 : Asator, Barnum, Canvas, Fiord, Yoredale. Tissu catégorie 3 : Clay, Hallingdal, Molly, Mylla, Steelcut Trio, Tonus. Tissu catégorie 4 : Beda, Cifrado, Ecriture, Moss, Vidar. Tissu catégorie 5 : Gentle, Karakorum, Saxion, Sisu, Zade. Tissu catégorie 6 : Fuse. Cuir catégorie 2 : Noble Leather.";

test("le tableau des revêtements se lit, cuir compris, et quitte le texte", () => {
  const { categories, rest } = splitPriceCategories(EV1);
  assert.equal(categories?.title, "Revêtements par catégorie de prix");
  assert.deepEqual(
    categories?.rows.map((r) => r.label),
    [1, 2, 3, 4, 5, 6].map((n) => `Tissu catégorie ${n}`).concat("Cuir catégorie 2"),
  );
  assert.deepEqual(categories?.rows[2].materials, ["Clay", "Hallingdal", "Molly", "Mylla", "Steelcut Trio", "Tonus"]);
  assert.deepEqual(categories?.rows[6].materials, ["Noble Leather"]);
  assert.equal(rest, "Module EV1A, patins feutre. Essai EN 16139 niveau 2.");
});

test("« Tissus par catégorie de prix » ; le texte qui suit reste", () => {
  const { categories, rest } = splitPriceCategories(
    "Housse amovible. Tissus par catégorie de prix : Tissu catégorie 1 : Grain, Remix. Tissu catégorie 6 : Fuse. Lavable à 30 °C.",
  );
  assert.equal(categories?.title, "Tissus par catégorie de prix");
  assert.equal(categories?.rows.length, 2);
  assert.equal(rest, "Housse amovible. Lavable à 30 °C.");
});

test("un texte sans tableau reste intact", () => {
  const text = "Composition de deux modules. Housse amovible.";
  assert.deepEqual(splitPriceCategories(text), { categories: null, rest: text });
  assert.equal(splitPriceCategories("Tissus par catégorie de prix : à venir").categories, null);
});

test("la finition choisie désigne sa catégorie", () => {
  const c = splitPriceCategories(EV1).categories!;
  assert.equal(categoryOf(c, "Tissu catégorie 3"), 2);
  assert.equal(categoryOf(c, "Cuir catégorie 2"), 6);
  assert.equal(categoryOf(c, "Moss 0014"), 3);
  assert.equal(categoryOf(c, "Steelcut Trio 0213"), 2);
  assert.equal(categoryOf(c, "Hot Madison"), 0);
  assert.equal(categoryOf(c, "Default Title"), -1);
});

test("la fiche de démonstration porte le tableau, sans doublon dans les caractéristiques", () => {
  const p = demoProducts.find((x) => x.numericId === "109");
  assert.equal(p?.priceCategories?.rows.length, 6);
  const features = p?.specs.flatMap((g) => g.specs).find((s) => s.label === "Caractéristiques produit");
  assert.equal(features?.value, "Housse amovible, patins feutre.");
});
