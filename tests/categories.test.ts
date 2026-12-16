import { test } from "node:test";
import assert from "node:assert/strict";
import {
  categoryCounts,
  categoryOptions,
  categoryOf,
  CATEGORY_NAMES,
  OTHER_CATEGORY,
  typesOfCategories,
} from "../app/domain/categories";

test("menu du catalogue et du devis : univers, groupes, synonymes et nombres de la marque", () => {
  const facets = { types: ["Chaises", "Suspensions"], keywords: { Suspensions: ["lustre"] } };
  assert.deepEqual(categoryOptions([], facets, "luminaires"), [
    { value: "Suspensions", group: "Luminaires", count: 0, keywords: ["lustre"] },
  ]);
  assert.deepEqual(categoryOptions([{ type: "Chaises", count: 6 }], facets), [
    { value: "Chaises", group: "Sièges", count: 6, keywords: undefined },
  ]);
});

test("les types des collections du site gardent leur catégorie", () => {
  assert.equal(categoryOf("Chaise de bar"), "Chaises");
  assert.equal(categoryOf("Élément de canapé"), "Canapés");
  assert.equal(categoryOf("Lampe baladeuse"), "Lampes nomades");
  assert.equal(categoryOf("Décoration de Noël"), "Objets décoratifs & cadres");
  assert.equal(categoryOf("Transat"), "Chaises longues");
});

test("les autres types passent par les règles, accents et apostrophes compris", () => {
  assert.equal(categoryOf("Chaise de comptoir"), "Chaises");
  assert.equal(categoryOf("Tabouret de comptoir"), "Tabourets et bancs");
  assert.equal(categoryOf("Cuillère à œuf"), "Couverts");
  assert.equal(categoryOf("Abat-jour"), "Accessoires de luminaires");
  assert.equal(categoryOf("Grille-pain"), "Ustensiles & cuisine");
  assert.equal(categoryOf("Pince à barbecue"), "Brasero & barbecue");
  assert.equal(categoryOf("Housse d’ordinateur"), "Paniers et corbeilles");
  assert.equal(categoryOf("Table de ping-pong"), "Enfants & jeux");
  assert.equal(categoryOf("Lit de jour"), "Canapés");
  assert.equal(categoryOf("Kit de montage de table"), "Pièces & accessoires de mobilier");
  assert.equal(categoryOf("Tapis de sapin"), "Objets décoratifs & cadres");
  assert.equal(categoryOf("Truc inconnu"), OTHER_CATEGORY);
  assert.equal(categoryOf(""), "");
});

test("une catégorie choisie devient la liste de ses types ; un ancien type reste tel quel", () => {
  const all = ["Chaise", "Chaise de bar", "Tabouret", "Vase"];
  assert.deepEqual(typesOfCategories(["Chaises"], all).sort(), ["Chaise", "Chaise de bar"]);
  assert.deepEqual(typesOfCategories(["Vase"], all), ["Vase"]);
});

test("les nombres s'additionnent par catégorie, dans l'ordre du menu du site", () => {
  const out = categoryCounts([
    { type: "Vase", count: 2 },
    { type: "Chaise de bar", count: 3 },
    { type: "Chaise", count: 1 },
  ]);
  assert.deepEqual(out, [
    { type: "Chaises", count: 4 },
    { type: "Vases", count: 2 },
  ]);
  assert.ok(CATEGORY_NAMES.length <= 42);
});

test("une fiche au type vague se range d'après son titre", async () => {
  const { categoryOfProduct } = await import("../app/domain/categories");
  const a = (title: string) => categoryOfProduct({ productType: "Accessoire", title });
  assert.equal(a("Accessoire Type 75 Mini jeu de ressorts"), "Accessoires de luminaires");
  assert.equal(a("Butées de chaise Bistro (Lot de 8)"), "Pièces & accessoires de mobilier");
  assert.equal(a("Nuancier Velvet"), "Échantillons & nuanciers");
  assert.equal(a("Photophore Molly Marie (Lot de 3)"), "Bougeoirs, bougies & photophores");
  assert.equal(a("Accessoire Bonbonnière 02 Josephine"), "Vaisselle & assiettes");
  assert.equal(a("Serre-livres Compile"), "Étagères et bibliothèques");
  assert.equal(a("Socle pour Edison The Giant"), "Accessoires de luminaires");
  assert.equal(a("Accessoire Moving Chain"), OTHER_CATEGORY);
  assert.equal(categoryOfProduct({ productType: "Vase", title: "Accessoire pied" }), "Vases");
});

test("la recherche du menu passe par les mots de la catégorie, sans accents", async () => {
  const { categoryKeywords, keywordMatch } = await import("../app/domain/categories");
  const kw = categoryKeywords(["Cuillère à moka"]);
  assert.equal(keywordMatch("Couverts", kw["Couverts"], "cuillere a moka"), "cuillère à moka");
  assert.equal(keywordMatch("Accessoires de luminaires", kw["Accessoires de luminaires"], "abat"), "abat-jour");
  assert.equal(keywordMatch("Chaises", kw["Chaises"], "chai"), "");
  assert.equal(keywordMatch("Chaises", kw["Chaises"], "vase"), null);
});
