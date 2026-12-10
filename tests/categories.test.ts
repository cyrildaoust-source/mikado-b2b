import { test } from "node:test";
import assert from "node:assert/strict";
import {
  categoryCounts,
  categoryOf,
  CATEGORY_NAMES,
  OTHER_CATEGORY,
  typesOfCategories,
} from "../app/domain/categories";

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
  assert.ok(CATEGORY_NAMES.length <= 41);
});
