import test from "node:test";
import assert from "node:assert/strict";
import { addRoom, emptyQuote, fiscalTotals, lineSchema, moveRoom, quoteSchema, quoteSections } from "../app/domain/quote";
import { roomPictures, setRoomCover } from "../app/domain/room-cover";
import { distributeProducts } from "../app/domain/room-products";

const cdn = "https://cdn.shopify.com/s/files/1/1/files/";
const id = "gid://shopify/ProductVariant/42";
const product = lineSchema.parse({
  id: "p", name: "Fauteuil", variantId: id, qty: 1, price: 25000, discount: 0,
  image: cdn + "fauteuil.png", vatRate: 21,
});
const { state } = distributeProducts(addRoom(addRoom(emptyQuote(), "Salon", "a"), "Bureau", "b"), [product], ["a"]);

test("la pièce montre le produit retenu le plus cher à l’unité, quelle que soit la quantité", () => {
  const [room] = quoteSections(state);
  const group = room.groups[0];
  const sofa = { ...product, id: "sofa", image: cdn + "sofa-bleu.png", price: 180000 };
  const alternative = { ...sofa, id: "autre", price: 220000, image: cdn + "autre.png" };
  const groups = [
    { ...group, items: [{ ...product, qty: 12 }] },
    { ...group, id: "canapés", items: [alternative, sofa], selected: sofa.id },
  ];
  assert.deepEqual(roomPictures({ ...room, groups }), [sofa.image, product.image]);
  assert.deepEqual(roomPictures({ ...room, groups: [groups[0], { ...groups[1], selected: alternative.id }] }),
    [alternative.image, product.image]);
  assert.deepEqual(roomPictures(room), [product.image]);
});

test("un lot ne gonfle pas le prix unitaire et les images de repli suivent le prix des articles", () => {
  const [room] = quoteSections(state);
  const group = room.groups[0];
  const part = { ...product, id: "pied", image: cdn + "pied.png", price: 2000, qty: 6 };
  const lot = { ...product, image: part.image, variantId: null, parts: [part, product], price: 37000 };
  const lamp = { ...product, id: "lampe", image: cdn + "lampe.png", price: 30000 };
  const groups = [
    { ...group, items: [lot] },
    { ...group, id: "lumière", selected: lamp.id, items: [lamp] },
  ];
  assert.deepEqual(roomPictures({ ...room, groups }), [lamp.image, product.image, part.image]);
  assert.deepEqual(roomPictures({ ...room, groups: [{ ...group, items: [{ ...product, image: "" }] }] }), []);
  assert.deepEqual(roomPictures({ ...room, groups: [] }), []);
});

test("photo personnelle enregistrée par pièce, conservée après déplacement, amovible sans changer le devis", () => {
  const edited = quoteSchema.parse(setRoomCover(state, "b", "image-01"));
  assert.equal(edited.rooms?.[1].cover, "image-01");
  const moved = moveRoom(edited, "b", -1);
  assert.equal(moved.rooms?.[0].cover, "image-01");
  assert.equal(moved.rooms?.[1].cover, undefined);
  assert.equal(setRoomCover(moved, "b").rooms?.[0].cover, undefined);
  assert.deepEqual(fiscalTotals(state), fiscalTotals(moved));
  assert.equal(quoteSchema.safeParse(setRoomCover(state, "b", "../photo")).success, false);
  assert.equal(setRoomCover(state, "absent", "image"), state);
});

test("les pièces sans identifiant d’anciens devis restent lisibles avec une photo", () => {
  const legacy = { ...state, rooms: undefined, groups: state.groups.map((g) => ({ ...g, sectionId: "", section: "S".repeat(150) })) };
  const room = quoteSections(legacy)[0];
  const edited = quoteSchema.parse(setRoomCover(legacy, room.id, "image-01"));
  assert.equal(edited.rooms?.[0].id, edited.groups[0].sectionId);
  assert.equal(edited.rooms?.[0].cover, "image-01");
  assert.deepEqual(fiscalTotals(legacy), fiscalTotals(edited));
});
