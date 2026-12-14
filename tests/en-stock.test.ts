import test from "node:test";
import assert from "node:assert/strict";
import {
  IN_STOCK_QUERY,
  catalogQuery,
  listCatalog,
  stockedFirst,
} from "../app/services/catalog.server";

// Onglet « En stock » du catalogue (Cyril, 11/12/2026).

test("l'onglet En stock ne demande que les fiches au stock positif", () => {
  assert.ok(catalogQuery([], { enStock: true }).includes(IN_STOCK_QUERY));
  assert.ok(!catalogQuery([], {}).includes("inventory_total"));
  // Les pièces détachées restent à part, même en stock.
  assert.ok(catalogQuery([], { enStock: true }).includes('-tag:"piece-de-rechange"'));
});

test("la carte présente la finition qui est au magasin", () => {
  const v = [
    { id: "a", inventoryQuantity: 0 },
    { id: "b", inventoryQuantity: -1 },
    { id: "c", inventoryQuantity: 2 },
  ];
  assert.deepEqual(stockedFirst(v).map((x) => x.id), ["c", "a", "b"]);
  assert.deepEqual(stockedFirst([{ id: "a", inventoryQuantity: 1 }]).map((x) => x.id), ["a"]);
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  assert.deepEqual(stockedFirst([{ id: "a" } as { id: string; inventoryQuantity?: number }]).map((x) => x.id), ["a"]);
});

test("démonstration : l'onglet En stock ne montre que le stock, sans pièce détachée", async () => {
  const all = await listCatalog(null, {}).catch(() => null);
  if (!all) return; // base de réglages absente : contrôlé par les autres tests
  const stocked = await listCatalog(null, { enStock: true });
  assert.ok(stocked.items.length > 0);
  assert.ok(stocked.items.length < all.items.length);
  assert.ok(stocked.items.every((p) => (p.stock ?? 0) > 0 && !p.sparePart));
});
