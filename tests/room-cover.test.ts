import test from "node:test";
import assert from "node:assert/strict";
import { addRoom, emptyQuote, fiscalTotals, lineSchema, moveRoom, quoteSchema, quoteSections } from "../app/domain/quote";
import { bestScene, roomPicture, setRoomCover } from "../app/domain/room-cover";
import { distributeProducts } from "../app/domain/room-products";

const cdn = "https://cdn.shopify.com/s/files/1/1/files/";
const photo = (name: string, width = 1440, height = 900) => ({ url: cdn + name, width, height });
const id = "gid://shopify/ProductVariant/42";
const product = lineSchema.parse({
  id: "p", name: "Fauteuil", variantId: id, qty: 1, price: 25000, discount: 0,
  image: cdn + "fauteuil.png", vatRate: 21,
});
const { state } = distributeProducts(addRoom(addRoom(emptyQuote(), "Salon", "a"), "Bureau", "b"), [product], ["a"]);

test("la couverture de pièce ne remplace jamais la première photo de la variante dans le catalogue", () => {
  const others = [
    photo("premiere.jpg"), photo("autre-coloris.PNG?v=1"), photo("dessin.jpg"), photo("swatch.jpg"),
    photo("detail.jpg"), photo("dimensions.png"), photo("test.jpg", 350, 240), photo("variante.jpg", 900, 900),
    { ...photo("a.jpg"), url: "https://example.org/ambiance.jpg" }, null,
  ];
  assert.equal(bestScene(others), undefined);
  const scene = photo("salon_lf_1.jpg", 990, 990);
  assert.equal(bestScene([...others, photo("paysage.jpg"), scene]), scene.url);
  assert.equal(product.image, cdn + "fauteuil.png");
});

test("une ambiance doit appartenir à un article retenu de cette pièce, y compris dans un lot", () => {
  const [room] = quoteSections(state);
  const other = { ...product, id: "autre", variantId: "gid://shopify/ProductVariant/17" };
  const group = room.groups[0];
  const options = { ...room, groups: [{ ...group, items: [...group.items, other] }] };
  const scenes = { [other.variantId]: cdn + "autre.jpg" };
  assert.deepEqual(roomPicture(options, scenes), { scene: undefined, images: [product.image] });
  assert.equal(roomPicture(options, { [id]: cdn + "salon.jpg" }).scene, cdn + "salon.jpg");
  const lot = { ...group.items[0], image: "", variantId: null, parts: [other] };
  assert.equal(roomPicture({ ...room, groups: [{ ...group, items: [lot] }] }, scenes).scene, scenes[other.variantId]);
  assert.deepEqual(roomPicture({ ...room, groups: [] }, scenes), { scene: undefined, images: [] });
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
