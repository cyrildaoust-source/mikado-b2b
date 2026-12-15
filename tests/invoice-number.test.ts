import test from "node:test";
import assert from "node:assert/strict";
import { nextInvoiceNumbers } from "../app/domain/invoice-number";

// Défaut 49 : le numéro proposé suit la séquence réelle.
test("numéro de facture : suite de la série la plus fournie", () => {
  const used = [
    { number: "FAC/2026/0441", at: "2026-12-02" },
    { number: "FAC/2026/0541", at: "2026-12-10" },
    { number: "FAC/2026/00000123456-REV2-AVOIR-PARTIEL", at: "2026-12-05" },
  ];
  assert.deepEqual(nextInvoiceNumbers(used, 2, 2026), ["FAC/2026/0542", "FAC/2026/0543"]);
});

test("numéro de facture : nouvelle année, série vide, numéro déjà pris", () => {
  assert.deepEqual(nextInvoiceNumbers([{ number: "F2025-0120", at: null }], 1, 2026), ["F2026-0001"]);
  assert.deepEqual(nextInvoiceNumbers([], 1, 2026), ["FAC/2026/0001"]);
  assert.deepEqual(nextInvoiceNumbers([{ number: "12345678901", at: null }], 1, 2026), ["FAC/2026/0001"]);
  assert.deepEqual(
    nextInvoiceNumbers(
      [
        { number: "A-7", at: "2026-01-01" },
        { number: "A-9", at: "2026-01-02" },
      ],
      1,
      2026,
    ),
    ["A-10"],
  );
});
