import test from "node:test";
import assert from "node:assert/strict";
import { addRoom, emptyQuote, fiscalTotals, lineSchema, quoteSections, removeLine } from "../app/domain/quote";
import { distributeProducts } from "../app/domain/room-products";

const product = lineSchema.parse({ id: "p", name: "Chaise", sku: "CH", qty: 3, price: 10000, discount: 0, vatRate: 21 });
const project = addRoom(addRoom(emptyQuote(), "Salon", "a"), "Salon", "b");

test("la quantité s’applique à chaque pièce une seule fois, même si les noms sont identiques", () => {
  const { state, lines } = distributeProducts(project, [product], ["b", "a", "b"]);
  assert.equal(lines.length, 2);
  assert.notEqual(lines[0].id, lines[1].id);
  assert.deepEqual(state.groups.map((g) => g.sectionId), ["b", "a"]);
  assert.deepEqual(lines.map((line) => line.qty), [3, 3]);
  assert.deepEqual(fiscalTotals(state), fiscalTotals(distributeProducts(project, [{ ...product, qty: 6 }], ["a"]).state));
  assert.equal(project.groups.length, 0);
});

test("sans pièce, le produit reste au devis et peut être retiré indépendamment", () => {
  const first = distributeProducts(project, [product], []);
  const second = distributeProducts(first.state, [product], []);
  const [room] = quoteSections(second.state);
  assert.equal(room.title, "À répartir");
  assert.equal(room.groups.length, 2);
  assert.deepEqual(fiscalTotals(removeLine(second.state, second.lines[0].id)), fiscalTotals(first.state));
});

test("une pièce supprimée annule toute la répartition", () => {
  assert.throws(() => distributeProducts(project, [product], ["a", "supprimée"]), /pièce/);
  assert.equal(project.groups.length, 0);
});

test("la destination à répartir reste unique même après un changement de langue", () => {
  const sameName = addRoom(project, "À répartir", "c");
  const first = distributeProducts(sameName, [product], []);
  const second = distributeProducts({ ...first.state, language: "en" }, [product], []);
  const sections = quoteSections(second.state, { empty: true });
  assert.equal(sections.length, 4);
  assert.equal(sections.find((r) => r.id === "c")?.groups.length, 0);
  assert.equal(sections.find((r) => r.id === "unassigned")?.groups.length, 2);
  assert.throws(() => distributeProducts(second.state, [product], ["a", "unassigned"]), /pièce/);
});
