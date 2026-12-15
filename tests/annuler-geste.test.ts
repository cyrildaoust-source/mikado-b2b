import test from "node:test";
import assert from "node:assert/strict";
import {
  addToLot,
  emptyQuote,
  lineSchema,
  makeLot,
  removeLine,
  restoreLine,
  setQuantity,
  type QuoteState,
} from "../app/domain/quote";
import { undoFeedbackChoices, withFeedbackChoices } from "../app/domain/feedback";

// Relecture du 15/12/2026 : « Annuler » défait le geste seul ; une quantité
// changée pendant les 10 s reste.

const line = (id: string, name = id) =>
  lineSchema.parse({ id, name, qty: 1, price: 10000, discount: 0, vatRate: 21 });

function draft(): QuoteState {
  const s = emptyQuote();
  s.groups = [
    { id: "g1", section: "Salon", sectionId: "s", selected: "a", syncQty: true, items: [line("a"), line("b")] },
    { id: "g2", section: "Salon", sectionId: "s", selected: "c", syncQty: true, items: [line("c")] },
    { id: "g3", section: "Salon", sectionId: "s", selected: "d", syncQty: true, items: [line("d")] },
  ];
  s.extras = [
    { ...line("opt"), selected: true, parent: "g2" },
    { ...line("pose"), selected: true },
  ];
  return s;
}

const qty = (s: QuoteState, id: string) =>
  s.groups.flatMap((g) => g.items).find((i) => i.id === id)?.qty;

test("annuler une suppression remet la ligne à sa place et garde la retouche faite depuis", () => {
  const before = draft();
  const after = setQuantity(removeLine(before, "c"), "d", 4);
  const back = restoreLine(after, before, "c");
  assert.deepEqual(back.groups.map((g) => g.id), ["g1", "g2", "g3"]);
  assert.equal(qty(back, "d"), 4, "la quantité changée pendant les 10 s reste");
  assert.ok(back.extras.some((e) => e.id === "opt"), "l'option du produit revient avec lui");
});

test("annuler la suppression d'une alternative la remet à son rang", () => {
  const before = draft();
  before.groups[0].selected = "b";
  const after = setQuantity(removeLine(before, "b"), "c", 3);
  const back = restoreLine(after, before, "b");
  assert.deepEqual(back.groups[0].items.map((i) => i.id), ["a", "b"]);
  assert.equal(back.groups[0].selected, "b");
  assert.equal(qty(back, "c"), 3);
});

test("annuler la suppression d'une prestation ou d'un produit de lot", () => {
  const before = draft();
  const extra = restoreLine(setQuantity(removeLine(before, "pose"), "a", 2), before, "pose");
  assert.deepEqual(extra.extras.map((e) => e.id), ["opt", "pose"]);
  assert.equal(qty(extra, "a"), 2);

  const lotted = addToLot(makeLot(draft(), "d", "lot"), "lot", [line("e")]);
  const part = restoreLine(removeLine(lotted, "e"), lotted, "e");
  const lot = part.groups.flatMap((g) => g.items).find((i) => i.id === "lot");
  assert.deepEqual(lot?.parts?.map((p) => p.id), ["d", "e"]);
  assert.equal(lot?.price, 20000, "le lot est recalculé");
});

test("annuler n'ajoute pas une ligne déjà revenue", () => {
  const before = draft();
  const back = restoreLine(before, before, "c");
  assert.deepEqual(back, before);
});

test("annuler la reprise des choix ne défait que les choix repris", () => {
  const before = draft();
  const applied = withFeedbackChoices(before, { groups: { g1: "b" }, options: { opt: false } });
  // Après la reprise, l'architecte change une quantité et décoche la prestation.
  let current = setQuantity(applied, "c", 5);
  current = { ...current, extras: current.extras.map((e) => (e.id === "pose" ? { ...e, selected: false } : e)) };
  const back = undoFeedbackChoices(current, before, applied);
  assert.equal(back.groups[0].selected, "a");
  assert.equal(back.extras.find((e) => e.id === "opt")?.selected, true);
  assert.equal(back.extras.find((e) => e.id === "pose")?.selected, false, "retouche gardée");
  assert.equal(qty(back, "c"), 5, "quantité gardée");
});

test("annuler la reprise laisse un choix retouché depuis", () => {
  const before = draft();
  before.groups[0].items.push(line("x"));
  const applied = withFeedbackChoices(before, { groups: { g1: "b" } });
  const current = { ...applied, groups: applied.groups.map((g) => (g.id === "g1" ? { ...g, selected: "x" } : g)) };
  assert.equal(undoFeedbackChoices(current, before, applied).groups[0].selected, "x");
});
