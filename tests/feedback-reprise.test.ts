import test from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, lineSchema, setDeliveryFee } from "../app/domain/quote";
import { feedbackChanges, withFeedbackChoices } from "../app/domain/feedback";

const line = (id: string, name: string) =>
  lineSchema.parse({ id, name, qty: 1, price: 10000, discount: 0, vatRate: 21 });

function draft() {
  let s = emptyQuote();
  s.groups = [
    { id: "canape", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
      items: [line("a", "Canapé A"), line("b", "Canapé B")] },
  ];
  s.extras = [{ ...line("table", "Table basse"), selected: true, parent: "canape" }];
  s = setDeliveryFee(s, true, "liv", 5);
  return s;
}

test("constat 32 : la reprise liste ce qui change dans le brouillon", () => {
  const s = draft();
  const choices = { groups: { canape: "b" }, options: { table: false } };
  assert.deepEqual(feedbackChanges(s, choices), [
    { kind: "alternative", from: "Canapé A", to: "Canapé B" },
    { kind: "option", name: "Table basse", included: false },
  ]);
  const next = withFeedbackChoices(s, choices);
  assert.equal(next.groups[0].selected, "b");
  assert.equal(next.extras.find((e) => e.id === "table")!.selected, false);
  // Une fois reprise, plus rien ne change : le bouton n'a plus d'effet.
  assert.deepEqual(feedbackChanges(next, choices), []);
});

test("constat 32 : la comparaison se fait avec le brouillon, pas avec la version vue", () => {
  const s = draft();
  // L'architecte a déjà retenu le canapé B depuis l'envoi.
  s.groups[0].selected = "b";
  assert.deepEqual(feedbackChanges(s, { groups: { canape: "b" }, options: {} }), []);
  // Un identifiant disparu du brouillon est ignoré.
  assert.deepEqual(feedbackChanges(s, { groups: { canape: "x", autre: "y" }, options: { z: true } }), []);
});

test("relecture du 15/12/2026 : le retour n'est marqué repris qu'avec l'enregistrement de ses choix", async () => {
  const { feedbackMarkFields, readFeedbackMark, pendingFeedbackMark } = await import("../app/domain/feedback");
  const mark = { feedback: 12, applied: true };
  const form = new FormData();
  for (const [k, v] of Object.entries({ intent: "save", ...feedbackMarkFields(mark) })) form.set(k, v);
  assert.deepEqual(readFeedbackMark(form), mark);
  assert.equal(readFeedbackMark(new FormData()), null, "un enregistrement ordinaire ne marque rien");
  assert.deepEqual(feedbackMarkFields(null), {});
  // Enregistrement refusé ou coupé : le marqueur repart avec le suivant.
  assert.equal(pendingFeedbackMark(mark, mark, false), mark);
  // Enregistré : plus rien à marquer.
  assert.equal(pendingFeedbackMark(mark, mark, true), null);
  // « Annuler » pendant l'envoi : le démarquage reste à envoyer.
  const undo = { feedback: 12, applied: false };
  assert.equal(pendingFeedbackMark(undo, mark, true), undo);
});
