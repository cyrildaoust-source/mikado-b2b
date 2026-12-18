import test from "node:test";
import assert from "node:assert/strict";
import { dropOnQuote, reclassifyLine } from "../app/domain/move";
import { chosen, emptyQuote, fiscalTotals, lineSchema, quoteSchema, quoteSections, type QuoteState } from "../app/domain/quote";

const line = (id: string, qty = 1) => lineSchema.parse({ id, name: id, qty, price: 100, discount: 0, vatRate: 21 });
const group = (id: string, sectionId: string, ids: string[], qty = 1) => ({
  id,
  sectionId,
  section: sectionId,
  selected: ids[0],
  syncQty: true,
  items: ids.map((i) => line(i, qty)),
});
const state = (): QuoteState => ({
  ...emptyQuote(),
  groups: [
    group("g1", "salon", ["a", "a2"], 2),
    group("g2", "salon", ["b"]),
    group("g3", "cuisine", ["c"]),
  ],
  extras: [],
});

test("variante retenue vers option, puis variante : une seule ligne au total, fiche intacte", () => {
  const s = state();
  s.groups[0].selected = "a2";
  const item = { ...s.groups[0].items[1], manualRef: "MUR 4", manualColor: "#431500", price: 600, detail: "Deux couches" };
  s.groups[0].items[1] = item;
  const option = reclassifyLine(s, "a2", "g1", "option");
  assert.equal(chosen(option.groups[0]).id, "a");
  assert.deepEqual(option.extras, [{ ...item, parent: "g1", selected: false }]);
  assert.equal(fiscalTotals(option).gross, fiscalTotals(state()).gross);
  option.extras[0].selected = true;
  assert.equal(fiscalTotals(option).gross, fiscalTotals(state()).gross + 1452);
  const result = reclassifyLine(option, "a2", "g1", "variant");
  assert.equal(result.extras.length, 0);
  assert.deepEqual(result.groups[0].items[1], item);
  assert.equal(fiscalTotals(result).gross, fiscalTotals(state()).gross);
});

test("rattacher une ligne libre conserve la quantité et désynchronise les quantités différentes", () => {
  const s = state();
  const result = reclassifyLine(s, "b", "g1", "variant");
  assert.equal(result.groups[0].syncQty, false);
  assert.equal(result.groups[0].items[2].qty, 1);
  assert.equal(result.groups.length, 2);
  assert.equal(quoteSchema.safeParse(result).success, true);
  const option = reclassifyLine(s, "b", "g1", "option");
  assert.equal(option.extras[0].parent, "g1");
  assert.equal(option.groups.length, 2);
  assert.equal(reclassifyLine(s, "a", "g1", "option"), s);
  assert.equal(reclassifyLine(s, "b", "g3", "option"), s);
  assert.equal(reclassifyLine(option, "a", "g3", "variant"), option);
});

test("un poste en attente peut changer de pièce mais reste indépendant des choix", () => {
  const s = state();
  s.groups[1].items[0].pendingQuote = true;
  assert.equal(reclassifyLine(s, "b", "g1", "option"), s);
  assert.equal(dropOnQuote(s, { kind: "group", groupId: "g2" }, { kind: "group", groupId: "g1" }), s);
  assert.equal(dropOnQuote(s, { kind: "line", lineId: "a2" }, { kind: "group", groupId: "g2" }), s);
  const moved = dropOnQuote(s, { kind: "group", groupId: "g2" }, { kind: "section", sectionId: "cuisine", title: "Cuisine" });
  assert.equal(moved.groups.at(-1)?.items[0].pendingQuote, true);
});

test("un produit glissé sur une autre pièce y passe, en fin de pièce", () => {
  const s = dropOnQuote(
    state(),
    { kind: "group", groupId: "g1" },
    { kind: "section", sectionId: "cuisine", title: "Cuisine" },
  );
  assert.deepEqual(
    s.groups.map((g) => g.id),
    ["g2", "g3", "g1"],
  );
  assert.equal(s.groups[2].section, "Cuisine");
  assert.equal(s.groups[2].items.length, 2);
});

test("déplacer le premier produit conserve l'ordre des pièces aux lignes entrelacées", () => {
  const s = state();
  const [a, b, c] = s.groups;
  s.groups = [a, c, b];
  const moved = dropOnQuote(
    s,
    { kind: "group", groupId: a.id },
    { kind: "section", sectionId: c.sectionId, title: c.section },
  );
  assert.deepEqual(quoteSections(moved).map((r) => [r.id, r.groups.map((g) => g.id)]), [
    ["salon", ["g2"]],
    ["cuisine", ["g3", "g1"]],
  ]);
});

test("un produit glissé sur un autre devient son alternative, à sa quantité", () => {
  const s = dropOnQuote(
    state(),
    { kind: "group", groupId: "g3" },
    { kind: "group", groupId: "g1" },
  );
  assert.deepEqual(
    s.groups.map((g) => g.id),
    ["g1", "g2"],
  );
  assert.deepEqual(
    s.groups[0].items.map((i) => i.id),
    ["a", "a2", "c"],
  );
  assert.equal(s.groups[0].items[2].qty, 2);
  assert.equal(s.groups[0].selected, "a");
});

test("une alternative sortie vers une pièce devient un produit retenu", () => {
  const s = dropOnQuote(
    state(),
    { kind: "line", lineId: "a2" },
    { kind: "section", sectionId: "cuisine", title: "Cuisine" },
  );
  assert.deepEqual(
    s.groups[0].items.map((i) => i.id),
    ["a"],
  );
  const moved = s.groups.at(-1)!;
  assert.equal(moved.sectionId, "cuisine");
  assert.equal(moved.selected, "a2");
});

test("retirer l'alternative retenue retient la suivante", () => {
  const start = state();
  start.groups[0].selected = "a2";
  const s = dropOnQuote(
    start,
    { kind: "line", lineId: "a2" },
    { kind: "group", groupId: "g2" },
  );
  assert.equal(s.groups[0].selected, "a");
  assert.deepEqual(
    s.groups[1].items.map((i) => i.id),
    ["b", "a2"],
  );
});

test("un dépôt sur soi-même ne change rien", () => {
  const start = state();
  assert.equal(
    dropOnQuote(
      start,
      { kind: "group", groupId: "g1" },
      { kind: "group", groupId: "g1" },
    ),
    start,
  );
  assert.equal(
    dropOnQuote(
      start,
      { kind: "group", groupId: "g1" },
      { kind: "section", sectionId: "salon", title: "salon" },
    ),
    start,
  );
});
