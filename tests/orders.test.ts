import test from "node:test";
import assert from "node:assert/strict";
import { lineSchema } from "../app/domain/quote";
import { NO_BRAND, brandItems, brandItemsLabel, brandNet, linesByBrand, projectProgress, receivedOf, settled } from "../app/domain/orders";

const line = (id: string, vendor?: string) =>
  lineSchema.parse({ id, name: id, qty: 1, price: 100, discount: 0, vendor });

test("lignes par marque : ordre du devis, ligne sans marque à part", () => {
  const map = linesByBrand([line("a", "Vitra"), line("b"), line("c", "Vitra")], (l) => l.vendor);
  assert.deepEqual([...map.keys()], ["Vitra", NO_BRAND]);
  assert.deepEqual(map.get("Vitra")!.map((l) => l.name), ["a", "c"]);
  // Défaut 15 : montant propre à la marque, au prix du devis.
  assert.equal(brandNet({ lines: map.get("Vitra")! }), 200);
  assert.equal(brandItems({ lines: map.get("Vitra")! }), 2);
});

test("avancement du projet", () => {
  const b = (o: boolean, a: boolean) => ({ orderedAt: o ? 1 : null, arrivedAt: a ? 1 : null });
  assert.equal(projectProgress([], null).step, "todo");
  assert.equal(projectProgress([b(false, false), b(false, false)], null).step, "todo");
  assert.equal(projectProgress([b(true, false), b(false, false)], null).step, "partial");
  assert.equal(projectProgress([b(true, false), b(true, true)], null).step, "ordered");
  assert.equal(projectProgress([b(true, true), b(true, true)], null).step, "arrived");
  assert.equal(projectProgress([b(false, false)], new Date()).step, "delivered");
});

// Relecture du 15/12/2026, défaut 3 : une marque arrivée ne dit plus en même
// temps « Reçu 0 / 1 » et « Arrivée annoncée le … ».
test("marque arrivée : tout reçu, plus de date annoncée", () => {
  const brand = {
    vendor: "&Tradition",
    lines: [
      { key: "a#0", name: "a", sku: "A", qty: 2, net: 100, received: 0 },
      { key: "b#0", name: "b", sku: "B", qty: 1, net: 50, received: 1 },
    ],
    orderedAt: "2026-12-01T10:00:00Z",
    reference: "",
    arrivedAt: "2026-12-15T10:00:00Z",
    expectedAt: "2026-12-24T10:00:00Z",
    revisedAt: "2026-12-28T10:00:00Z",
    delayCause: "rupture",
  };
  const s = settled(brand);
  assert.deepEqual(receivedOf(s), { received: 3, total: 3, partial: false });
  assert.equal(s.expectedAt, null);
  assert.equal(s.revisedAt, null);
  assert.equal(s.delayCause, "");
  assert.equal(s.orderedAt, "2026-12-01T10:00:00Z");
  // Arrivée saisie sans commande : la frise ne montre pas « Arrivé » avant « Commandé ».
  assert.equal(settled({ ...brand, orderedAt: null }).orderedAt, brand.arrivedAt);
  // Pas encore arrivée : quantités et dates gardées telles quelles.
  const open = settled({ ...brand, arrivedAt: null });
  assert.equal(open, settled(open));
  assert.deepEqual(receivedOf(open), { received: 1, total: 3, partial: true });
  assert.equal(open.expectedAt, "2026-12-24T10:00:00Z");
});

test("compteur d'articles : produits, puis pièces quand la quantité diffère (relecture 5, défaut 25)", () => {
  assert.equal(brandItemsLabel({ lines: [{ qty: 2 }] }), "1 produit · 2 pièces");
  assert.equal(brandItemsLabel({ lines: [{ qty: 1 }, { qty: 1 }, { qty: 1 }] }), "3 produits");
  assert.equal(brandItemsLabel({ lines: [{ qty: 1 }] }), "1 produit");
});
