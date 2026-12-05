import test from "node:test";
import assert from "node:assert/strict";
import { byOffice } from "../app/services/classes.server";
import { PRO_SMALL_PROJECT_MAX, proDeposit } from "../app/domain/pro-deposit";
import { sellerVatLabel } from "../app/domain/seller";

test("bureau partagé : chaque collègue reçoit le chiffre de tout le bureau", () => {
  // 1 a créé le bureau, 2 et 3 l'ont rejoint ; 9 est seul.
  const history = new Map([
    [1, [10]],
    [2, [20]],
    [3, [30]],
    [9, [90]],
  ]);
  const offices = new Map([
    [2, 1],
    [3, 1],
  ]);
  const out = byOffice(history, offices, [1, 2, 3, 9]);
  for (const id of [1, 2, 3])
    assert.deepEqual([...out.get(id)!].sort((a, b) => a - b), [10, 20, 30]);
  assert.deepEqual(out.get(9), [90]);
});

test("acompte demandé à l'architecte : 40 %, 30 % sous le plafond du petit projet", () => {
  // Plafond pas encore donné par Cyril : tout à 40 %.
  assert.deepEqual(proDeposit(100_00, null), { percent: 40, small: false, amount: 40_00 });
  assert.equal(proDeposit(500_000_00, null).percent, 40);
  // Avec un plafond réglé, un petit projet passe à 30 %.
  assert.deepEqual(proDeposit(1_000_00, 2_000_00), { percent: 30, small: true, amount: 300_00 });
  // « Moins de 8 000 € HTVA » (Cyril, 04/12/2026) : le plafond est exclu.
  assert.equal(proDeposit(1_999_99, 2_000_00).percent, 30);
  assert.equal(proDeposit(2_000_00, 2_000_00).percent, 40);
  assert.equal(PRO_SMALL_PROJECT_MAX, 8_000_00);
  assert.equal(proDeposit(7_999_99, PRO_SMALL_PROJECT_MAX).percent, 30);
  assert.equal(proDeposit(8_000_00, PRO_SMALL_PROJECT_MAX).percent, 40);
});

test("PDF : « N° d'entreprise » pour un numéro sans TVA active", () => {
  assert.equal(sellerVatLabel({ vatActive: false }), "N° d'entreprise");
  assert.equal(sellerVatLabel({ vatActive: true }), "TVA");
  // Ancien devis figé sans le drapeau : TVA, comme avant.
  assert.equal(sellerVatLabel({}), "TVA");
  assert.equal(sellerVatLabel(null), "TVA");
});

test("Mikado Deco facture toujours 40 % sans plafond de petit projet", async () => {
  const { proDepositFor } = await import("../app/services/pro-deposit.server");
  delete process.env.PRO_SMALL_PROJECT_MAX_EUR;
  assert.equal(proDepositFor(1_000_00).percent, 40);
});

test("un nouveau devis propose 40 % d'acompte au client", async () => {
  const { newQuote } = await import("../app/domain/quote");
  const s = newQuote();
  assert.equal(s.payment, "deposit");
  assert.equal(s.depositPercent, 40);
  assert.match(s.terms, /40 % à la commande, solde de 60 % avant livraison/);
});

test("un devis vaut un mois, même jour le mois suivant", async () => {
  const { validityFrom } = await import("../app/domain/quote");
  assert.equal(validityFrom(new Date("2026-12-05T10:00:00Z")), "2027-01-05");
  assert.equal(validityFrom(new Date("2027-01-31T10:00:00Z")), "2027-02-28");
  // 23 h 30 UTC le 31 décembre : déjà le 1er janvier à Bruxelles.
  assert.equal(validityFrom(new Date("2026-12-31T23:30:00Z")), "2027-02-01");
});
