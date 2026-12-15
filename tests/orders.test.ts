import test from "node:test";
import assert from "node:assert/strict";
import { lineSchema } from "../app/domain/quote";
import { NO_BRAND, brandItems, brandNet, linesByBrand, projectProgress } from "../app/domain/orders";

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
