import { test } from "node:test";
import assert from "node:assert/strict";
import { coverVariant, productGallery, splitProductMedia } from "../app/domain/product-photos";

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

test("les choix combinés gardent la vue en situation après les photos de finition", () => {
  const finishes = [grey, sand, ...Array.from({ length: 25 }, (_, i) => ({ image: `tissu-${i}.png` }))];
  const media = [...finishes.map((v) => ({ image: { url: v.image } })), { image: { url: room.url, altText: room.alt } }];
  const photos = splitProductMedia({ vendor: "Marque", title: product.title }, media, finishes);
  const options = [{ values: ["Gris", "Sable"] }, { values: ["Poli", "Noir"] }];
  const chair = { ...product, ...photos, options, productVariants: finishes };
  assert.deepEqual(productGallery(chair, grey), [{ url: grey.image, alt: "Repos — Gris" }, room]);
  assert.equal(productGallery(chair, { title: "Bleu", image: "" })[0].url, main.url);
});

test("les dessins de chaque marque restent hors galerie, même avec une copie non légendée", () => {
  const drawing = { url: "finition.jpg?v=1", alt: "Dessin de dimensions — Repos" };
  const side = { url: "profil.jpg", alt: "Dessin de dimensions — Repos, profil" };
  for (const vendor of ["Vitra", "Fermob", "&Tradition"]) {
    const media = splitProductMedia({ vendor, title: "Repos" }, [
      { image: { url: "finition.jpg?width=240" } },
      { image: { url: "dimensions.png", altText: "Vue en situation" } },
      { alt: drawing.alt, image: { url: drawing.url } },
      { image: { url: "finition.jpg?width=600", altText: drawing.alt } },
      { alt: "Profil", image: { url: side.url, altText: side.alt } },
      { alt: drawing.alt, image: null },
      {},
    ]);
    assert.deepEqual(media.dimensionDrawings, [drawing, side]);
    assert.deepEqual(media.images, [{ url: "dimensions.png", alt: "Vue en situation" }]);
    const page = { ...product, ...media, image: "finition.jpg" };
    assert.deepEqual(productGallery(page, { title: "Gris", image: side.url }), media.images);
  }
});

test("seuls les anciens libellés de &Tradition complètent le préfixe commun", () => {
  const media = ["Flowerpot – dessin technique", "Schéma de dimensions", "Dimensional drawing"].map(
    (altText, i) => ({ image: { url: `photo-${i}.jpg`, altText } }),
  );
  for (const vendor of ["&Tradition", "And Tradition"]) {
    const page = splitProductMedia({ vendor, title: "Flowerpot" }, media);
    assert.equal(page.dimensionDrawings.length, 3);
    assert.deepEqual(page.images, []);
  }
  assert.equal(splitProductMedia({ vendor: "Vitra", title: "Repos" }, media).images.length, 3);
});

test("la galerie reste limitée à vingt vues, même avec une finition hors de la première page", () => {
  const media = Array.from({ length: 125 }, (_, i) => ({ image: { url: `photo-${i}.jpg` } }));
  const page = splitProductMedia({ vendor: "Vitra", title: "Repos" }, media);
  assert.equal(page.images.length, 20);
  const gallery = productGallery({ ...product, ...page }, grey);
  assert.equal(gallery.length, 20);
  assert.equal(gallery[0].url, grey.image);
});
