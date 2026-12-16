import { test } from "node:test";
import assert from "node:assert/strict";
import { productGallery } from "../app/domain/product-photos";

const main = { url: "fauteuil.jpg", alt: "Fauteuil" };
const room = { url: "salon.jpg", alt: "Salon" };
const product = {
  title: "Repos",
  image: main.url,
  imageAlt: main.alt,
  images: [room, { ...main, url: "fauteuil.jpg?width=240" }],
};
const variant = { title: "Sable", image: "tissu.jpg" };

test("la photo du produit précède la mise en scène et le tissu, sans doublons Shopify", () => {
  assert.deepEqual(productGallery(product, variant), [
    main,
    room,
    { url: variant.image, alt: variant.title },
  ]);
  assert.deepEqual(productGallery(product, { ...variant, image: main.url }), [main, room]);
});
test("la variante sert de repli quand le produit n’a aucune photo", () => {
  assert.equal(productGallery({ ...product, image: "" }, variant)[0].url, room.url);
  const withFabric = { ...product, image: "", images: [{ url: "tissu.jpg?width=320", alt: "Sable" }, main] };
  assert.deepEqual(productGallery(withFabric, variant), [main, { url: variant.image, alt: variant.title }]);
  const empty = { ...product, image: "", images: [] };
  assert.deepEqual(productGallery(empty, variant), [{ url: variant.image, alt: variant.title }]);
  assert.deepEqual(productGallery(empty), []);
});
