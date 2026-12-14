import test from "node:test";
import assert from "node:assert/strict";
import {
  brandPurchase,
  type PurchaseOrder,
} from "../app/domain/supplier-orders";
import { brandStep, withPurchase } from "../app/domain/orders";

// Constat 16 : Commandé et Arrivé d'une marque lus sur les bons Shopify.

const po = (over: Partial<PurchaseOrder>): PurchaseOrder => ({
  id: "gid://shopify/InventoryPurchaseOrder/1",
  name: "#PO12",
  status: "ORDERED",
  dateCreated: "2026-12-05T10:00:00Z",
  orderedAt: "2026-12-06T09:00:00Z",
  archivedAt: null,
  supplier: "HAY",
  lines: [
    { title: "Chaise", variantTitle: null, sku: "HAY-1", qty: 4 },
    { title: "Table", variantTitle: null, sku: "HAY-2", qty: 1 },
  ],
  transfers: [],
  ...over,
});
const received = (date: string | null = "2026-12-12T15:00:00Z") => ({
  id: "gid://shopify/InventoryTransfer/1",
  name: "#T1",
  status: "TRANSFERRED",
  totalQuantity: 5,
  shipments: [
    {
      status: "RECEIVED",
      totalAcceptedQuantity: 5,
      totalReceivedQuantity: 5,
      arrivesAt: null,
      dateReceived: date,
    },
  ],
});
const since = "2026-12-04T10:00:00Z";

test("SKU du devis sur un bon commandé : commandé, date du passage en commande", () => {
  const p = brandPurchase(["HAY-1", "HAY-2"], "", [po({})], since)!;
  assert.equal(p.orderedAt, "2026-12-06T09:00:00Z");
  assert.equal(p.arrived, false);
  assert.equal(p.arrivedAt, null);
  assert.deepEqual(
    p.orders.map((o) => [o.name, o.step]),
    [["#PO12", "no-transfer"]],
  );
  assert.equal(p.found, 2);
  assert.equal(p.of, 2);
});

test("bon reçu couvrant tous les SKU : arrivé à la date de réception", () => {
  const p = brandPurchase(
    ["HAY-1", "HAY-2"],
    "",
    [po({ transfers: [received()] })],
    since,
  )!;
  assert.equal(p.arrived, true);
  assert.equal(p.arrivedAt, "2026-12-12T15:00:00Z");
});

test("bon reçu sans date de réception : la date du bon", () => {
  const p = brandPurchase(["HAY-1"], "", [po({ transfers: [received(null)] })], since)!;
  assert.equal(p.arrivedAt, "2026-12-06T09:00:00Z");
});

test("un SKU manque : commandé en partie, jamais arrivé", () => {
  const p = brandPurchase(
    ["HAY-1", "HAY-9"],
    "",
    [po({ transfers: [received()] })],
    since,
  )!;
  assert.equal(p.found, 1);
  assert.equal(p.of, 2);
  assert.equal(p.arrived, false);
});

test("brouillon, archivé ou bon antérieur au projet : écartés", () => {
  assert.equal(brandPurchase(["HAY-1"], "", [po({ status: "DRAFT" })], since), null);
  assert.equal(
    brandPurchase(["HAY-1"], "", [po({ archivedAt: "2026-12-07T00:00:00Z" })], since),
    null,
  );
  // Bon du stock du magasin, passé avant la contresignature.
  assert.equal(
    brandPurchase(
      ["HAY-1"],
      "",
      [po({ dateCreated: "2026-11-01T10:00:00Z", orderedAt: "2026-11-01T10:00:00Z" })],
      since,
    ),
    null,
  );
  // La veille de la contresignature reste admise.
  assert.ok(
    brandPurchase(
      ["HAY-1"],
      "",
      [po({ orderedAt: "2026-12-03T18:00:00Z" })],
      since,
    ),
  );
});

test("référence notée = nom du bon : lié même sans SKU ni date", () => {
  const old = po({
    name: "#PO7",
    lines: [{ title: "Lampe", variantTitle: null, sku: null, qty: 1 }],
    dateCreated: "2026-10-01T10:00:00Z",
    orderedAt: null,
    transfers: [received()],
  });
  const p = brandPurchase(["X-1"], "po7", [old], since)!;
  assert.deepEqual(p.orders.map((o) => o.name), ["#PO7"]);
  assert.equal(p.orderedAt, "2026-10-01T10:00:00Z");
  assert.equal(p.arrived, true);
});

test("aucune référence ni SKU : rien de lié", () => {
  assert.equal(brandPurchase([""], "", [po({})], since), null);
});

const manual = {
  vendor: "HAY",
  lines: [],
  orderedAt: null,
  reference: "",
  arrivedAt: null,
  expectedAt: null,
  revisedAt: null,
  delayCause: "",
};

test("fusion : sans Shopify, la saisie seule (offline)", () => {
  const b = withPurchase({ ...manual, orderedAt: "2026-12-01T00:00:00Z" }, null, false);
  assert.equal(b.link, "offline");
  assert.equal(brandStep(b), "ordered");
});

test("fusion : Shopify lu sans bon lié, la saisie reste (none)", () => {
  const b = withPurchase({ ...manual, arrivedAt: "2026-12-10T00:00:00Z" }, null, true);
  assert.equal(b.link, "none");
  assert.equal(brandStep(b), "arrived");
});

test("fusion : le bon Shopify fait Commandé puis Arrivé", () => {
  const ordered = withPurchase(
    manual,
    brandPurchase(["HAY-1"], "", [po({})], since),
    true,
  );
  assert.equal(ordered.link, "shopify");
  assert.equal(brandStep(ordered), "ordered");
  assert.equal(ordered.reference, "#PO12");
  const arrived = withPurchase(
    manual,
    brandPurchase(["HAY-1"], "", [po({ transfers: [received()] })], since),
    true,
  );
  assert.equal(brandStep(arrived), "arrived");
  assert.equal(arrived.arrivedAt, "2026-12-12T15:00:00Z");
});
