import test from "node:test";
import assert from "node:assert/strict";
import {
  projectPurchase,
  purchaseStep,
  purchaseView,
  supplierOrders,
  type PurchaseOrder,
} from "../app/domain/supplier-orders";
import {
  PURCHASE_API_VERSION,
  demoPurchaseOrders,
  readPurchaseOrders,
  supplierOrdersOperations,
} from "../app/services/supplier-orders.server";
import type { Admin } from "../app/services/shopify-api.server";

const po = (over: Partial<PurchaseOrder>): PurchaseOrder => ({
  id: "gid://shopify/InventoryPurchaseOrder/1",
  name: "#PO1",
  status: "ORDERED",
  dateCreated: "2026-12-01T10:00:00Z",
  archivedAt: null,
  supplier: "HAY",
  lines: [{ title: "Chaise", variantTitle: null, sku: "HAY-1", qty: 4 }],
  transfers: [],
  ...over,
});
const transfer = (status: string, received = 0, accepted = received) => ({
  id: "gid://shopify/InventoryTransfer/1",
  name: "#T1",
  status,
  totalQuantity: 4,
  shipments: [
    {
      status: "IN_TRANSIT",
      totalAcceptedQuantity: accepted,
      totalReceivedQuantity: received,
      arrivesAt: "2026-12-20",
    },
  ],
});

test("étape d'un bon : brouillon, sans transfert, en route, partiel, reçu", () => {
  assert.equal(purchaseStep(po({ status: "DRAFT" })), "draft");
  assert.equal(purchaseStep(po({})), "no-transfer");
  assert.equal(
    purchaseStep(po({ transfers: [transfer("CANCELED")] })),
    "no-transfer",
  );
  assert.equal(
    purchaseStep(po({ transfers: [transfer("READY_TO_SHIP")] })),
    "waiting",
  );
  assert.equal(
    purchaseStep(po({ transfers: [transfer("IN_PROGRESS", 2)] })),
    "partial",
  );
  assert.equal(
    purchaseStep(po({ transfers: [transfer("TRANSFERRED", 4)] })),
    "received",
  );
});

test("vue d'un bon : pièces commandées, acceptées, arrivée annoncée", () => {
  const v = purchaseView(po({ transfers: [transfer("IN_PROGRESS", 3, 2)] }));
  assert.equal(v.ordered, 4);
  assert.equal(v.accepted, 2);
  assert.equal(v.arrivesAt, "2026-12-20");
});

test("par marque : bons ouverts, reste à recevoir, bons reçus à part, archivés écartés", () => {
  const s = supplierOrders([
    po({ id: "a", name: "#PO1", transfers: [transfer("IN_PROGRESS", 1)] }),
    po({
      id: "b",
      name: "#PO2",
      supplier: "Vitra",
      dateCreated: "2026-12-05T10:00:00Z",
    }),
    po({
      id: "c",
      name: "#PO3",
      supplier: "Vitra",
      status: "DRAFT",
      dateCreated: "2026-12-06T10:00:00Z",
    }),
    po({ id: "d", name: "#PO4", transfers: [transfer("TRANSFERRED", 4)] }),
    po({ id: "e", name: "#PO5", archivedAt: "2026-12-02T00:00:00Z" }),
  ]);
  assert.deepEqual(
    s.open.map((r) => r.supplier),
    ["HAY", "Vitra"],
  );
  assert.equal(s.open[0].pending, 3);
  // Le brouillon ne compte pas dans le reste à recevoir ; le plus récent d'abord.
  assert.deepEqual(
    s.open[1].orders.map((o) => o.name),
    ["#PO3", "#PO2"],
  );
  assert.equal(s.open[1].pending, 4);
  assert.deepEqual(
    s.received.map((o) => o.name),
    ["#PO4"],
  );
  assert.equal(s.missingTransfer, 1);
  assert.equal(s.drafts, 1);
});

test("projet : références trouvées sur un bon commandé, jamais sur un brouillon", () => {
  const pos = [
    po({ transfers: [transfer("TRANSFERRED", 4)] }),
    po({
      name: "#PO2",
      status: "DRAFT",
      lines: [{ title: "x", variantTitle: null, sku: "HAY-2", qty: 1 }],
    }),
  ];
  assert.deepEqual(projectPurchase(["HAY-1", "HAY-2", ""], pos), {
    found: 1,
    of: 2,
    received: 1,
    orders: ["#PO1"],
  });
  assert.equal(projectPurchase(["AUTRE"], pos), null);
  assert.equal(projectPurchase([], pos), null);
});

test("démonstration : chaque étape est représentée", () => {
  const steps = new Set(
    demoPurchaseOrders(new Date("2026-12-13T10:00:00Z")).map(purchaseStep),
  );
  assert.deepEqual([...steps].sort(), [
    "draft",
    "no-transfer",
    "partial",
    "received",
    "waiting",
  ]);
});

const fakeAdmin = (responses: unknown[], seen: unknown[] = []): Admin => ({
  async graphql(query, options) {
    seen.push({ query, variables: options?.variables });
    const body = responses.shift();
    return new Response(JSON.stringify(body), { status: 200 });
  },
});
const raw = (id: string) => ({
  id,
  name: `#${id}`,
  status: "ORDERED",
  dateCreated: "2026-12-01T10:00:00Z",
  archivedAt: null,
  origin: { supplierName: "HAY" },
  lineItems: {
    nodes: [
      {
        title: "Chaise",
        variantTitle: null,
        totalQuantity: 2,
        inventoryItem: { sku: "HAY-1" },
      },
    ],
  },
  transfers: { nodes: [] },
});

test("lecture Shopify : version 2026-10, pages lues à rebours, les plus récents d'abord", async () => {
  assert.equal(PURCHASE_API_VERSION, "2026-10");
  assert.doesNotMatch(supplierOrdersOperations.purchaseOrdersQuery, /mutation/);
  const seen: { variables: { before: string | null } }[] = [];
  const admin = fakeAdmin(
    [
      {
        data: {
          inventoryPurchaseOrders: {
            nodes: [raw("3"), raw("4")],
            pageInfo: { hasPreviousPage: true, startCursor: "c1" },
          },
        },
      },
      {
        data: {
          inventoryPurchaseOrders: {
            nodes: [raw("1"), raw("2")],
            pageInfo: { hasPreviousPage: false, startCursor: "c0" },
          },
        },
      },
    ],
    seen,
  );
  const r = await readPurchaseOrders(admin);
  assert.equal(r.state, "ok");
  if (r.state !== "ok") return;
  assert.deepEqual(
    r.orders.map((o) => o.id),
    ["4", "3", "2", "1"],
  );
  assert.equal(r.orders[0].lines[0].sku, "HAY-1");
  assert.equal(r.truncated, false);
  assert.deepEqual(
    seen.map((s) => s.variables.before),
    [null, "c1"],
  );
});

test("lecture Shopify : droit manquant signalé, panne sans erreur", async () => {
  const denied = fakeAdmin([
    {
      data: { inventoryPurchaseOrders: null },
      errors: [
        {
          message: "Access denied for inventoryPurchaseOrders field.",
          extensions: { code: "ACCESS_DENIED" },
        },
      ],
    },
  ]);
  assert.deepEqual(await readPurchaseOrders(denied), { state: "access" });
  const broken: Admin = {
    async graphql() {
      return new Response("oups", { status: 502 });
    },
  };
  assert.deepEqual(await readPurchaseOrders(broken), { state: "error" });
});
