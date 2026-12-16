import { test } from "node:test";
import assert from "node:assert/strict";
import { coverVariant, productGallery } from "../app/domain/product-photos";

const main = { url: "repos-sable.png", alt: "Repos sable" };
const room = { url: "salon.jpg", alt: "Salon" };
const product = {
  title: "Repos",
  image: main.url,
  imageAlt: main.alt,
  images: [room, { ...main, url: "repos-sable.png?width=240" }],
};
const grey = { title: "Gris", image: "repos-gris.png" };
const sand = { title: "Sable", image: "repos-sable.png?v=5" };

test("la variante de couverture Shopify n’est pas toujours la première", () => {
  assert.equal(coverVariant(product.image, [grey, sand]), sand);
  assert.equal(coverVariant("", [{ image: "" }]), undefined);
  assert.equal(coverVariant(product.image, [grey]), undefined);
  assert.deepEqual(productGallery(product), [main, room]);
});

test("le produit dans la finition choisie précède les vues en situation, sans doublons", () => {
  const gallery = { ...product, images: [...product.images, { url: grey.image + "?width=320", alt: "" }] };
  assert.deepEqual(productGallery(gallery, grey), [
    { url: grey.image, alt: "Repos — Gris" }, main, room,
  ]);
  assert.deepEqual(productGallery(product, sand), [{ url: sand.image, alt: "Repos — Sable" }, room]);
  assert.equal(productGallery({ ...product, image: room.url }, grey)[0].url, grey.image);
});

test("une photo manquante ne crée ni image vide ni doublon", () => {
  assert.deepEqual(productGallery(product, { ...grey, image: "" }), [main, room]);
  const empty = { ...product, image: "", images: [] };
  assert.deepEqual(productGallery(empty, { title: "Default Title", image: grey.image }), [
    { url: grey.image, alt: product.title },
  ]);
  assert.deepEqual(productGallery(empty), []);
});
