import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyQuote,
  lineSchema,
  quoteIssues,
  quoteSchema,
  repriceExtras,
  setDeliveryFee,
  PRICE_TOO_BIG,
  TOTAL_TOO_BIG,
  type QuoteState,
} from "../app/domain/quote";

const line = (id: string, price: number, qty = 1) =>
  lineSchema.parse({ id, name: id, qty, price, discount: 0, vatRate: 21 });

function quote(price: number, qty: number): QuoteState {
  const s = quoteSchema.parse({
    ...emptyQuote(),
    groups: [{ id: "g1", sectionId: "s", section: "Salon", selected: "a", items: [line("a", 100000000)] }],
  });
  // Saisie à l'écran : le brouillon garde la valeur tapée, avant validation.
  const raw = { ...s, groups: [{ ...s.groups[0], items: [{ ...s.groups[0].items[0], price, qty }] }] };
  return repriceExtras(setDeliveryFee(raw, true, "livraison", 5));
}

test("constat 14 : une ligne à 1 000 000 € en quantité 999, livraison à 5 %, s'enregistre", () => {
  const s = quote(100000000, 999);
  const fee = s.extras.find((e) => e.deliveryFee)!;
  assert.equal(fee.price, Math.round((100000000 * 999 * 5) / 100));
  assert.ok(fee.price > 100000000, "la livraison dépasse le plafond d'une ligne saisie");
  const r = quoteSchema.safeParse(s);
  assert.equal(r.success, true);
});

test("constat 14 : une erreur dit la ligne en cause, en français, sans message Zod", () => {
  const s = quote(100000000, 99999);
  const r = quoteSchema.safeParse(s);
  assert.equal(r.success, false);
  const issues = quoteIssues(s, r.error!.issues);
  assert.deepEqual(issues.find((i) => i.lineId === "a"), { lineId: "a", message: "Quantité maximale : 10 000." });
  for (const i of issues) assert.doesNotMatch(i.message, /Too big|expected|Invalid/);
});

test("constat 14 : prix trop grand sur une ligne ou une prestation saisie", () => {
  const over = quote(100000001, 1);
  const r = quoteSchema.safeParse(over);
  assert.deepEqual(quoteIssues(over, r.error!.issues), [{ lineId: "a", message: PRICE_TOO_BIG }]);
  const base = quote(1000, 1);
  const extra = { ...line("pose", 1000), selected: true, price: 100000001 };
  const s = { ...base, extras: [...base.extras, extra] };
  const r2 = quoteSchema.safeParse(s);
  assert.deepEqual(quoteIssues(s, r2.error!.issues), [{ lineId: "pose", message: PRICE_TOO_BIG }]);
});

test("constat 14 : le total a son plafond, que la livraison calculée suit", () => {
  const s = quote(100000000, 10000);
  const groups = Array.from({ length: 11 }, (_, n) => ({
    ...s.groups[0],
    id: `g${n}`,
    selected: `a${n}`,
    items: [{ ...s.groups[0].items[0], id: `a${n}` }],
  }));
  const big = repriceExtras({ ...s, groups });
  const r = quoteSchema.safeParse(big);
  assert.equal(r.success, false);
  assert.ok(quoteIssues(big, r.error!.issues).some((i) => i.message === TOTAL_TOO_BIG && i.lineId === null));
});
