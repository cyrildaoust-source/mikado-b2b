import test from "node:test";
import assert from "node:assert/strict";
import {
  matchesDecision,
  odooInvoiceView,
  type OdooMove,
} from "../app/domain/odoo-invoice";
import { readOdooInvoices } from "../app/services/odoo-invoices.server";

// Constat 1 : la ligne « À facturer » lue dans Odoo.

const move = (over: Partial<OdooMove>): OdooMove => ({
  id: 10,
  name: "INV/2026/0042",
  state: "posted",
  payment_state: "not_paid",
  amount_untaxed: 1000,
  amount_residual: 1210,
  invoice_date_due: "2027-01-15",
  ref: false,
  reversed_entry_id: false,
  ...over,
});

test("facture validée non payée : n°, échéance, restant dû en centimes", () => {
  const v = odooInvoiceView([move({})], [], "https://odoo.example.be")!;
  assert.deepEqual(v, {
    number: "INV/2026/0042",
    dueDate: "2027-01-15",
    state: "not_paid",
    residual: 121000,
    credits: [],
    url: "https://odoo.example.be/web#id=10&model=account.move&view_type=form",
  });
});

test("aucune pièce : null ; brouillon sans numéro : état draft, pas de n°", () => {
  assert.equal(odooInvoiceView([], []), null);
  const v = odooInvoiceView([move({ state: "draft", name: "/" })], [])!;
  assert.equal(v.state, "draft");
  assert.equal(v.number, null);
  assert.equal(v.residual, 0);
  assert.equal(v.url, null);
});

test("statuts de paiement : payé, en cours, partiel, extourné, annulé", () => {
  const state = (...p: string[]) =>
    odooInvoiceView(
      p.map((payment_state, i) => move({ id: i + 1, payment_state })),
      [],
    )!.state;
  assert.equal(state("paid"), "paid");
  assert.equal(state("in_payment"), "in_payment");
  assert.equal(state("paid", "in_payment"), "in_payment");
  assert.equal(state("partial"), "partial");
  assert.equal(state("paid", "not_paid"), "partial");
  assert.equal(state("reversed"), "reversed");
  assert.equal(
    odooInvoiceView([move({ state: "cancel" })], [])!.state,
    "cancel",
  );
});

test("jalons : numéros joints, échéance la plus proche d'une facture ouverte", () => {
  const v = odooInvoiceView(
    [
      move({ id: 2, name: "INV/2", invoice_date_due: "2027-03-01", amount_residual: 500 }),
      move({ id: 1, name: "INV/1", payment_state: "paid", invoice_date_due: "2027-01-01", amount_residual: 0 }),
    ],
    [],
  )!;
  assert.equal(v.number, "INV/1, INV/2");
  assert.equal(v.dueDate, "2027-03-01");
  assert.equal(v.residual, 50000);
  assert.equal(v.state, "partial");
  assert.equal(v.url, null);
});

test("avoirs : ceux de la facture, non annulés, HTVA en centimes", () => {
  const v = odooInvoiceView(
    [move({})],
    [
      move({ id: 20, name: "RINV/1", amount_untaxed: 150.5, reversed_entry_id: [10, "INV"] }),
      move({ id: 21, name: "RINV/2", state: "cancel", reversed_entry_id: [10, "INV"] }),
      move({ id: 22, name: "RINV/3", reversed_entry_id: [99, "Autre"] }),
      move({ id: 23, name: "/", state: "draft", amount_untaxed: 10, reversed_entry_id: [10, "INV"] }),
    ],
  )!;
  assert.deepEqual(v.credits, [
    { number: "RINV/1", amount: 15050, state: "posted" },
    { number: "Avoir en brouillon", amount: 1000, state: "draft" },
  ]);
});

test("rapprochement : id du circuit, n° noté (casse libre) ou référence mikado", () => {
  const key = { invoiceNumber: " inv/2026/0042 ", quoteKey: "MD-12", invoiceIds: [7] };
  assert.ok(matchesDecision(key, move({ id: 7, name: "X" })));
  assert.ok(matchesDecision(key, move({})));
  assert.ok(matchesDecision(key, move({ name: "Y", ref: "mikado:MD-12:deposit" })));
  assert.ok(!matchesDecision(key, move({ name: "Y", ref: "mikado:MD-123:deposit" })));
  assert.ok(!matchesDecision({ ...key, invoiceNumber: null }, move({ name: "/" })));
});

test("Odoo non configuré : pas de lecture, repli sur la saisie", async () => {
  let called = false;
  const r = await readOdooInvoices(
    "demo.local",
    [{ id: 1, quoteId: 1, number: "MD-1", invoiceNumber: null }],
    async () => {
      called = true;
      return [] as never;
    },
  );
  assert.equal(r.available, false);
  assert.equal(called, false);
});
