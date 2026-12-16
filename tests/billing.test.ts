import { test } from "node:test";
import assert from "node:assert/strict";
import { billingMilestones } from "../app/domain/billing";
import { emptyQuote, fiscalTotals, lineSchema, lineTotal, paymentSchedule, quoteSchema } from "../app/domain/quote";

function quote(depositPercent: number) {
  const item = { id: "l", name: "Table", qty: 1, price: 103306, discount: 0, vatRate: 21 };
  return quoteSchema.parse({
    ...emptyQuote(),
    payment: "deposit",
    depositPercent,
    groups: [{ id: "g", section: "Salon", selected: item.id, items: [item] }],
  });
}

test("un acompte de 32,01 % sur 1 250 € arrondit 400,125 € à 400,13 € partout", () => {
  const s = quote(32.01);
  const totals = fiscalTotals(s);
  assert.equal(totals.gross, 125000);
  assert.equal(totals.deposit, 40013);
  assert.equal(totals.balance, 84987);
  assert.equal(s.terms, "Acompte de 32,01 % à la commande, solde de 67,99 % avant livraison");
  const stages = billingMilestones(s);
  assert.deepEqual(stages.map((x) => x.amount), [40013, 84987]);
  assert.deepEqual(stages.map((x) => x.percent), [32.01, 67.99]);
  assert.equal(stages[1].label, "Solde avant livraison · 67,99 %");
  assert.equal(billingMilestones(s, "en")[0].label, "Deposit on order · 32.01%");
  assert.equal(billingMilestones(s, "nl")[1].label, "Saldo vóór levering · 67,99 %");
  assert.equal(stages[0].tax + stages[1].tax, totals.tax);
  assert.deepEqual(paymentSchedule(s, totals.gross).map((x) => x.amount), [40013, 84987]);
});

test("une remise de 67,99 % laisse 400,13 € sur 1 250 € HTVA", () => {
  const line = lineSchema.parse({ id: "l", name: "Chaises", qty: 5, price: 25000, discount: 67.99 });
  assert.equal(lineTotal(line), 40013);
  assert.equal(lineTotal({ ...line, discount: 100 }), 0);
});

test("un acompte entier et les trois échéances gardent le montant du devis", () => {
  const s = quote(40);
  assert.deepEqual(billingMilestones(s).map((x) => x.amount), [50000, 75000]);
  assert.deepEqual(billingMilestones({ ...s, payment: "installments" }).map((x) => x.amount), [37500, 62500, 25000]);
});
