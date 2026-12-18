import { test } from "node:test";
import assert from "node:assert/strict";
import { inspirationOrder } from "../app/domain/inspiration-order";
import { newScene } from "../app/domain/inspiration-identity";

test("le premier écran varie les marques et familles, les autres vues passent après les autres produits", () => {
  const products = Array.from({ length: 64 }, (_, n) => ({
    id: String(n), vendor: String(n % 8), category: String(Math.floor(n / 8)), ambiances: 2,
  }));

  const slots = inspirationOrder(products);
  assert.deepEqual(inspirationOrder([...products].reverse()), slots);
  assert.equal(new Set(slots.slice(0, 8).map((s) => products[Number(s.id)].vendor)).size, 8);
  assert.equal(new Set(slots.slice(0, 8).map((s) => products[Number(s.id)].category)).size, 8);
  assert.equal(new Set(slots.slice(0, 64).map((s) => s.id)).size, 64);
  assert.equal(slots.length, 128);
  assert.ok(slots.slice(64).every((s) => s.index === 1));
  assert.deepEqual(inspirationOrder([{ ...products[0], ambiances: 0 }]), []);
});

test("les nouvelles versions et copies Shopify gardent leur signet mais n'ajoutent pas de carte", () => {
  const seen = new Set<string>();
  const file = "https://cdn.shopify.com/s/files/1/salon";

  assert.ok(newScene(seen, { image: file + ".jpg?v=1", imageKey: "a" }));
  assert.ok(!newScene(seen, { image: file + ".jpg?v=2", imageKey: "b" }));
  assert.ok(!newScene(seen, { image: file + "_87bcd853-8425-4211-abdb-0ddc691895b0.jpg", imageKey: "c" }));
  assert.ok(newScene(seen, { image: file + "-cuisine.jpg", imageKey: "d", sourceKey: "origine" }));
  assert.ok(!newScene(seen, { image: file + "-2.jpg", imageKey: "e", sourceKey: "origine" }));
});
