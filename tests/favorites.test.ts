import test from "node:test";
import assert from "node:assert/strict";
import { favoriteId } from "../app/domain/favorites";
import { catalogQuery } from "../app/services/catalog.server";

// Favoris (Cyril, 07/12/2026) : seul un identifiant numérique de produit est gardé.
test("favori : identifiant numérique du produit seulement", () => {
  assert.equal(favoriteId("8123456789"), "8123456789");
  assert.equal(favoriteId(" 42 "), "42");
  assert.equal(favoriteId("gid://shopify/Product/42"), null);
  assert.equal(favoriteId("42 OR vendor:x"), null);
  assert.equal(favoriteId(""), null);
  assert.equal(favoriteId(null), null);
  assert.equal(favoriteId("1".repeat(21)), null);
});

// « Mes favoris » et le filtre du devis : la recherche Shopify vise ces produits.
test("catalogue des favoris : recherche limitée aux produits gardés", () => {
  const q = catalogQuery([], { ids: ["12", "34"], vendors: ["HAY"] });
  assert.match(q, /\(id:12 OR id:34\)/);
  assert.match(q, /vendor:/);
  // Rien d'autre qu'un nombre ne passe dans la requête.
  assert.doesNotMatch(catalogQuery([], { ids: ["12) OR (vendor:x"] }), /vendor:x/);
  // Aucun favori : aucun produit, jamais tout le catalogue.
  assert.match(catalogQuery([], { ids: [] }), /\(id:0\)/);
  // Sans favoris demandés, la requête ne change pas.
  assert.doesNotMatch(catalogQuery([], {}), /id:/);
});

test("dossier : nom nettoyé, finition Shopify seulement", async () => {
  const { folderName, variantGid, FOLDER_NAME_MAX } = await import("../app/domain/favorites");
  assert.equal(folderName("  Villa \n Lune "), "Villa Lune");
  assert.equal(folderName(""), null);
  assert.equal(folderName("x".repeat(FOLDER_NAME_MAX + 1)), null);
  assert.equal(variantGid("gid://shopify/ProductVariant/12"), "gid://shopify/ProductVariant/12");
  assert.equal(variantGid("gid://shopify/Product/12"), null);
  assert.equal(variantGid("12"), null);
});
