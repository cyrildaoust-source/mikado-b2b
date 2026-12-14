import test from "node:test";
import assert from "node:assert/strict";
import {
  epcPayload,
  structuredReference,
  validStructuredReference,
} from "../app/domain/payment-transfer";

test("communication structurée : dix chiffres et contrôle modulo 97", () => {
  // 0000000019 % 97 = 19
  assert.equal(structuredReference(19), "+++000/0000/01919+++");
  // Reste nul : le contrôle vaut 97.
  assert.equal(structuredReference(97), "+++000/0000/09797+++");
  for (const n of [1, 42, 123456, 9_999_999_999])
    assert.ok(validStructuredReference(structuredReference(n)), String(n));
  assert.equal(validStructuredReference("+++000/0000/01918+++"), false);
  assert.equal(validStructuredReference("000/0000/01919"), false);
});

test("QR de virement EPC : champs dans l'ordre, IBAN compacté, montant en euros", () => {
  const lines = epcPayload({
    name: "Studio\nTest",
    iban: "be68 5390 0754 7034",
    bic: "GKCCBEBB",
    amount: 123456,
    reference: "+++000/0000/01919+++",
  }).split("\n");
  assert.deepEqual(lines, [
    "BCD",
    "002",
    "1",
    "SCT",
    "GKCCBEBB",
    "Studio Test",
    "BE68539007547034",
    "EUR1234.56",
    "",
    "",
    "+++000/0000/01919+++",
  ]);
});
