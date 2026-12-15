import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BASKET_MAX,
  basketAddResult,
  basketAdditions,
  parseBasketItem,
} from "../app/domain/sample-basket";

const item = (n: number) => ({
  variantId: `gid://shopify/ProductVariant/${n}`,
  productId: `gid://shopify/Product/${n}`,
  vendor: "Kvadrat",
  title: `Tissu ${n}`,
  finish: "",
  sku: "",
  image: "",
});

test("panier d'échantillons : une finition relue comme dans une demande", () => {
  assert.deepEqual(parseBasketItem({ ...item(1), image: "https://exemple.com/x.jpg" }), item(1));
  assert.equal(parseBasketItem({ variantId: "12", title: "x" }), null);
  assert.equal(parseBasketItem("n'importe quoi"), null);
});

test("panier d'échantillons : ajout, doublon, panier plein", () => {
  assert.equal(basketAddResult([], item(1)), "added");
  assert.equal(basketAddResult([item(1)], item(1)), "already");
  assert.equal(basketAddResult([item(1), item(2)], item(3), 2), "full");
  assert.equal(basketAddResult([], null), "invalid");
});

test("panier d'échantillons : la sélection du navigateur rejoint le panier sans doublon", () => {
  const add = basketAdditions([item(1)], [item(1), item(2), item(2), item(3)]);
  assert.deepEqual(
    add.map((i) => i.variantId),
    [item(2).variantId, item(3).variantId],
  );
});

test("panier d'échantillons : la reprise s'arrête au plafond", () => {
  const current = Array.from({ length: BASKET_MAX - 1 }, (_, i) => item(i));
  const add = basketAdditions(current, [item(100), item(101)]);
  assert.deepEqual(add.map((i) => i.variantId), [item(100).variantId]);
  assert.deepEqual(basketAdditions([...current, item(100)], [item(102)]), []);
});
