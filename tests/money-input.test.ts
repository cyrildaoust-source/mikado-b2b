import assert from "node:assert/strict";
import test from "node:test";
import { isMoneyDraft, pastedMoney } from "../app/domain/money-input";

test("prix en cours de saisie : accepter la correction et les deux séparateurs décimaux", () => {
  for (const draft of ["", "0", "0,", "123.", ",", ".5", ",05", "10.1", "10,10", "1000000,00"])
    assert.ok(isMoneyDraft(draft), draft);
  for (const draft of ["abc", "-1", "+1", "2e5", "1.239", "1,002", "0..", "2,5.3", "12 34"])
    assert.equal(isMoneyDraft(draft), false, draft);
});

test("prix collé : accepter les espaces de milliers usuels et le symbole euro final", () => {
  assert.equal(pastedMoney(" 1 234,50 € "), "1234,50");
  assert.equal(pastedMoney("1\u202f000\u00a0000,00\u00a0€"), "1000000,00");
  assert.equal(pastedMoney("12.34"), "12.34");
  assert.equal(pastedMoney(",50"), ",50");
  assert.equal(pastedMoney("0"), "0");
});

test("prix collé : refuser le bloc entier sans en extraire ni tronquer un montant", () => {
  for (const raw of ["", "€", "100 € 120 €", "1 2,50", "1\n234", "1\t234", "4e2", "1,234", "3.141", "10.0,2", "-50 €", "12a34", "100 EUR"])
    assert.equal(pastedMoney(raw), null, raw);
});
