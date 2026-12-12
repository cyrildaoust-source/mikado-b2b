import test from "node:test";
import assert from "node:assert/strict";
import { invoiceBalance } from "../app/domain/invoice-balance";
import {
  parseAccountingCsv,
  parseEuros,
  reconcile,
} from "../app/domain/accounting-csv";
import { allocateCredit } from "../app/services/referral.server";

// Constat 40 : 1 000 € HTVA, 800 € de crédit, acompte de 40 % plafonné au solde.
test("solde : avoirs, crédit, puis acompte plafonné au solde exigible", () => {
  const x = invoiceBalance({
    net: 100000,
    merchandisePro: 100000,
    credited: 0,
    referralCredit: 80000,
    deposit: { percent: 40, amount: 40000 },
  });
  assert.deepEqual(
    {
      referral: x.referral,
      due: x.due,
      deposit: x.deposit,
      capped: x.depositCapped,
      after: x.afterDeposit,
    },
    { referral: 80000, due: 20000, deposit: 20000, capped: true, after: 0 },
  );
  // Avoir de 300 € sur 1 000 € de marchandise (livraison au prorata) puis 100 € de crédit.
  const y = invoiceBalance({
    net: 105000,
    merchandisePro: 100000,
    credited: 30000,
    referralCredit: 10000,
    deposit: null,
  });
  assert.deepEqual([y.creditNotes, y.referral, y.due], [31500, 10000, 63500]);
  // Le crédit ne dépasse jamais ce qui reste facturé.
  assert.equal(
    invoiceBalance({
      net: 10000,
      merchandisePro: 10000,
      credited: 10000,
      referralCredit: 5000,
      deposit: null,
    }).due,
    0,
  );
});

// Constat 39 : 100 € de crédit, deux factures de 500 € : 100 puis 0, pas 100 et 100.
test("crédit réparti dans l'ordre de la file", () => {
  assert.deepEqual(
    [
      ...allocateCredit(10000, [
        { id: 1, net: 50000 },
        { id: 2, net: 50000 },
      ]),
    ],
    [
      [1, 10000],
      [2, 0],
    ],
  );
  assert.deepEqual(
    [
      ...allocateCredit(10000, [
        { id: 1, net: 3000 },
        { id: 2, net: 50000 },
      ]),
    ],
    [
      [1, 3000],
      [2, 7000],
    ],
  );
  assert.deepEqual([...allocateCredit(-5, [{ id: 1, net: 3000 }])], [[1, 0]]);
});

// Constat 84 : export comptable lu (Odoo en anglais, ou en français).
test("export comptable : lecture et écarts", () => {
  assert.equal(parseEuros("1 234,56 €"), 123456);
  assert.equal(parseEuros("1.234,56"), 123456);
  assert.equal(parseEuros("1,234.56"), 123456);
  // Audit du 12/12/2026 : points de milliers seuls et négatif entre parenthèses.
  assert.equal(parseEuros("1.234"), 123400);
  assert.equal(parseEuros("12.345.678"), 1234567800);
  assert.equal(parseEuros("12.50"), 1250);
  assert.equal(parseEuros("(12,50)"), -1250);
  const en = parseAccountingCsv(
    '﻿"Number","Untaxed Amount","Status","Payment Status"\n"F2026-001","1,000.00","Posted","Paid"\n"F2026-002","500.00","Cancelled","Not Paid"\n"F2026-003","250.00","Posted","Not Paid"\n',
  );
  assert.deepEqual(en[0], {
    number: "F2026-001",
    net: 100000,
    cancelled: false,
    paid: true,
  });
  assert.equal(en[1].cancelled, true);
  const fr = parseAccountingCsv(
    "Numéro;Montant HTVA;Statut;Statut de paiement\nF2026-004;99,50;Comptabilisé;Payé\n",
  );
  assert.deepEqual(fr[0], {
    number: "F2026-004",
    net: 9950,
    cancelled: false,
    paid: true,
  });
  assert.throws(() => parseAccountingCsv("a;b\n1;2"), /Colonne du numéro/);

  const out = reconcile(
    [
      { id: 1, invoiceNumber: "F2026-001", net: 100000, paid: false },
      { id: 2, invoiceNumber: "F2026-002", net: 50000, paid: false },
      { id: 3, invoiceNumber: "F2026-003", net: 20000, paid: false },
      { id: 4, invoiceNumber: null, net: 1, paid: false },
      { id: 5, invoiceNumber: "F2026-999", net: 1, paid: false },
      { id: 6, invoiceNumber: "f2026-004", net: 9950, paid: true },
    ],
    [...en, ...fr],
  );
  assert.deepEqual(
    out.map((o) => o.issue),
    [
      "Payée en comptabilité, pas encore notée dans Mikado Pro",
      "Annulée en comptabilité",
      "Montant HTVA différent en comptabilité (250,00 €)",
      "Numéro comptable manquant dans Mikado Pro",
      "Absente de l'export comptable",
      "",
    ],
  );
});
