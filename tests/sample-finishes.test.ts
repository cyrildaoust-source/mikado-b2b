import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleGroup, sampleItem } from "../app/domain/sample-finishes";

const product = {
  id: "45",
  title: "Canapé",
  vendor: "HAY",
  image: "canape.jpg",
};
const models = [
  {
    id: "gid://shopify/ProductVariant/7",
    title: "Écru",
    sku: "C7",
    selectedOptions: [{ name: "Tissu", value: "Écru" }],
  },
  {
    id: "gid://shopify/ProductVariant/8",
    title: "Olive",
    sku: "C8",
    selectedOptions: [{ name: "Tissu", value: "Olive" }],
  },
];
const options = [
  {
    name: "Tissu",
    optionValues: [
      { name: "Écru", swatch: { color: "#FEFCEC" } },
      { name: "Olive", swatch: { color: "olive" } },
    ],
  },
];

test("le panier garde la photo du modèle quand la finition n’a pas de photo", () => {
  const group = sampleGroup(product, models, options, true, "canape ecru");
  assert.equal(group.more, true);
  assert.equal(group.finishes.length, 1);
  assert.equal(group.finishes[0].color, "#FEFCEC");
  assert.deepEqual(sampleItem(group, group.finishes[0]), {
    productId: "45",
    title: "Canapé",
    vendor: "HAY",
    image: "canape.jpg",
    variantId: models[0].id,
    finish: "Écru",
    sku: "C7",
  });
});

test("le panier utilise le visuel de la finition demandée", () => {
  const finishes = [models[0], { ...models[1], image: "canape-olive.png" }];
  const group = sampleGroup(product, finishes, options, false, "olive");
  assert.equal(group.image, product.image);
  assert.equal(sampleItem(group, group.finishes[0]).image, "canape-olive.png");
});

test("recherche par référence et absence de pastille si Shopify ne fournit pas de couleur valide", () => {
  const bySku = sampleGroup(product, models, options, false, "HAY c8");
  assert.deepEqual(bySku.finishes, [
    { id: models[1].id, finish: "Olive", sku: "C8", color: "" },
  ]);
  const plain = sampleGroup(
    product,
    [{ id: "10", sku: null, title: "Default Title" }],
    [],
    false,
    "",
  );
  assert.deepEqual(plain.finishes, [
    { id: "10", finish: "", sku: "", color: "" },
  ]);
});
