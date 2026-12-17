import test from "node:test";
import assert from "node:assert/strict";
import { lineSchema } from "../app/domain/quote";
import { orderView } from "../app/domain/order-status";
import { NO_BRAND, linesByBrand, orderCounts, projectProgress } from "../app/domain/orders";

const line = (id: string, vendor?: string) =>
  lineSchema.parse({ id, name: id, qty: 1, price: 100, discount: 0, vendor });

test("lignes par marque : ordre du devis, ligne sans marque à part", () => {
  const map = linesByBrand([line("a", "Vitra"), line("b"), line("c", "Vitra")], (l) => l.vendor);
  assert.deepEqual([...map.keys()], ["Vitra", NO_BRAND]);
  assert.deepEqual(map.get("Vitra")!.map((l) => l.name), ["a", "c"]);
});

test("avancement du projet", () => {
  const b = (o: boolean, a: boolean) => ({ orderedAt: o ? new Date() : null, arrivedAt: a ? new Date() : null });
  assert.equal(projectProgress([], null).step, "todo");
  assert.equal(projectProgress([b(false, false), b(false, false)], null).step, "todo");
  assert.equal(projectProgress([b(true, false), b(false, false)], null).step, "partial");
  assert.equal(projectProgress([b(true, false), b(true, true)], null).step, "ordered");
  assert.equal(projectProgress([b(true, true), b(true, true)], null).step, "arrived");
  assert.equal(projectProgress([b(false, false)], new Date()).step, "delivered");
});

test("les compteurs mélangent les marques en cours et les projets prêts ou livrés", () => {
  const todo = { orderedAt: null, arrivedAt: null };
  const ordered = { orderedAt: new Date(), arrivedAt: null };
  const arrived = { orderedAt: null, arrivedAt: new Date() };
  const projects = [
    { deliveredAt: null, progress: projectProgress([todo, todo, ordered, arrived], null) },
    { deliveredAt: null, progress: projectProgress([arrived, arrived], null) },
    { deliveredAt: "2026-12-01", progress: projectProgress([todo], "2026-12-01") },
  ];
  const counts = { "a-commander": 2, "en-route": 1, "a-livrer": 1, livres: 31 };
  assert.deepEqual(orderCounts(projects, 31), counts);
  assert.deepEqual(orderCounts(projects.slice(0, 2), 31), counts);
});

test("commandes : un projet ouvre sa prochaine étape, un onglet explicite prime", () => {
  assert.equal(orderView(null), "a-commander");
  assert.equal(orderView(null, "todo"), "a-commander");
  assert.equal(orderView(null, "partial"), "a-commander");
  assert.equal(orderView(null, "ordered"), "en-route");
  assert.equal(orderView(null, "arrived"), "a-livrer");
  assert.equal(orderView(null, "delivered"), "livres");
  assert.equal(orderView("en-route", "arrived"), "en-route");
  assert.equal(orderView("a-commander", "delivered"), "a-commander");
});
