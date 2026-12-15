import test from "node:test";
import assert from "node:assert/strict";
import {
  canCancelOwn,
  canMove,
  isOverdue,
  nextStatuses,
  parseDelivery,
  parseNeededBy,
  parseSampleItems,
  sampleNumber,
  SAMPLE_ITEMS_MAX,
  type SampleItemInput,
} from "../app/domain/samples";

const item = (n: number, over: Partial<SampleItemInput> = {}) => ({
  variantId: `gid://shopify/ProductVariant/${n}`,
  productId: `gid://shopify/Product/${n}`,
  vendor: "Kvadrat",
  title: "Hallingdal 65",
  finish: "130",
  sku: `KVA-${n}`,
  image: "https://cdn.shopify.com/s/files/x.jpg",
  ...over,
});

test("échantillons : les finitions de la sélection sont relues champ par champ", () => {
  const got = parseSampleItems(
    JSON.stringify([
      item(1),
      item(1), // doublon
      item(2, { image: "https://ailleurs.example/x.jpg", title: "  Re  wool  " }),
      item(3, { variantId: "javascript:alert(1)" }),
      item(4, { title: "" }),
      "n'importe quoi",
    ]),
  );
  assert.equal(got.length, 2);
  assert.equal(got[0].image, "https://cdn.shopify.com/s/files/x.jpg");
  assert.equal(got[1].image, "", "photo hors Shopify écartée");
  assert.equal(got[1].title, "Re wool");
  assert.deepEqual(parseSampleItems("pas du json"), []);
  assert.deepEqual(parseSampleItems(JSON.stringify({ a: 1 })), []);
});

test("échantillons : au plus 30 finitions par demande", () => {
  const many = Array.from({ length: 40 }, (_, i) => item(i + 1));
  assert.equal(parseSampleItems(JSON.stringify(many)).length, SAMPLE_ITEMS_MAX);
});

test("échantillons : date à recevoir, remise et numéro", () => {
  const now = new Date("2026-12-11T10:00:00Z");
  assert.equal(parseNeededBy("2026-12-20", now)?.toISOString(), "2026-12-20T12:00:00.000Z");
  assert.equal(parseNeededBy("2026-12-11", now)?.toISOString(), "2026-12-11T12:00:00.000Z");
  assert.equal(parseNeededBy("2026-12-01", now), null, "date passée");
  assert.equal(parseNeededBy("20/12/2026", now), null);
  assert.equal(parseDelivery("envoi"), "envoi");
  assert.equal(parseDelivery("autre"), "magasin");
  assert.equal(sampleNumber(42), "ECH-0042");
});

test("échantillons : Mikado Deco fait avancer la demande dans l'ordre", () => {
  assert.deepEqual(nextStatuses("requested"), ["ready", "sent", "cancelled"]);
  assert.ok(canMove("ready", "returned"));
  assert.ok(canMove("sent", "returned"));
  assert.ok(!canMove("returned", "ready"));
  assert.ok(!canMove("cancelled", "ready"));
  assert.ok(!canMove("requested", "returned"), "rien à rendre avant la remise");
  assert.deepEqual(nextStatuses("inconnu"), []);
  assert.ok(canCancelOwn("requested"));
  assert.ok(!canCancelOwn("ready"));
});

test("échantillons : « à rendre » après 30 jours chez l'architecte", () => {
  const now = new Date("2026-12-11T10:00:00Z");
  const old = new Date("2026-11-01T10:00:00Z");
  assert.ok(isOverdue({ status: "ready", readyAt: old, sentAt: null }, now));
  assert.ok(isOverdue({ status: "sent", readyAt: null, sentAt: old }, now));
  assert.ok(!isOverdue({ status: "returned", readyAt: old, sentAt: old }, now));
  assert.ok(!isOverdue({ status: "ready", readyAt: new Date("2026-12-01T10:00:00Z"), sentAt: null }, now));
});
