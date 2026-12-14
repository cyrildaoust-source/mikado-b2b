import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  applyOdooFacts,
  readOdooInvoices,
  requestOdooInvoice,
} from "../../app/services/odoo-invoices.server";
import { invoiceQueue } from "../../app/services/decision.server";
import { emptyQuote } from "../../app/domain/quote";
import type { OdooRpc } from "../../app/services/odoo.server";

// Constat 1 : « À facturer » lu dans Odoo, pont simulé (aucun appel réel).
const shop = `odoo-${Date.now()}.local`;
const env = {
  ODOO_URL: "https://odoo.example.be",
  ODOO_DB: "db",
  ODOO_LOGIN: "l",
  ODOO_API_KEY: "k",
  ODOO_SHOP: shop,
  ODOO_COMPANY_ID: "1",
  ODOO_JOURNAL_ID: "8",
  ODOO_ACCOUNT_ID: "438",
  ODOO_TAX_ID: "5",
};
Object.assign(process.env, env);

async function decision(status: string) {
  const u = await db.user.create({
    data: { email: `o-${Date.now()}-${Math.random()}@test.be`, name: "Olga", role: "architect" },
  });
  const q = await db.quote.create({
    data: {
      shop,
      number: `MD-O-${Math.random().toString(36).slice(2, 8)}`,
      title: "Projet",
      customer: "",
      state: JSON.stringify({ ...emptyQuote(), project: "Projet" }),
      ownerId: u.id,
    },
  });
  const rev = await db.revision.create({
    data: { quoteId: q.id, version: 1, state: q.state },
  });
  const d = await db.quoteDecision.create({
    data: {
      quoteId: q.id,
      revisionId: rev.id,
      status,
      choices: "{}",
      clientFirstName: "A",
      clientLastName: "B",
      net: 0,
      tax: 0,
      gross: 0,
      deadline: new Date(),
      architectSignedAt: new Date(),
      billing: JSON.stringify({ kind: "architect", merchandisePro: 100000, delivery: 0, net: 100000 }),
    },
  });
  return { q, d };
}

test("lecture Odoo, report facturé puis payé, sans écriture Odoo", async () => {
  const { q, d } = await decision("signed");
  const calls: unknown[][] = [];
  let payment = "not_paid";
  const rpc = (async (model: string, method: string, args: unknown[]) => {
    calls.push([model, method, args]);
    assert.equal(method, "search_read");
    const domain = JSON.stringify(args);
    if (domain.includes("out_refund")) return [];
    return [
      {
        id: 42,
        name: "INV/2026/0042",
        state: "posted",
        payment_state: payment,
        amount_untaxed: 1000,
        amount_residual: payment === "paid" ? 0 : 1210,
        invoice_date_due: "2027-01-15",
        ref: `mikado:${q.number}:deposit`,
        reversed_entry_id: false,
      },
    ];
  }) as OdooRpc;
  let rows = await invoiceQueue(shop);
  let read = await readOdooInvoices(shop, rows, rpc);
  assert.equal(read.available, true);
  assert.deepEqual(read.byDecision.get(d.id), {
    number: "INV/2026/0042",
    dueDate: "2027-01-15",
    state: "not_paid",
    residual: 121000,
    credits: [],
    url: "https://odoo.example.be/web#id=42&model=account.move&view_type=form",
  });
  assert.equal(await applyOdooFacts(shop, rows, read), 1);
  let stored = await db.quoteDecision.findUniqueOrThrow({ where: { id: d.id } });
  assert.equal(stored.status, "invoiced");
  assert.equal(stored.invoiceNumber, "INV/2026/0042");
  assert.equal(stored.dueDate?.toISOString().slice(0, 10), "2027-01-15");
  assert.equal(stored.paidAt, null);

  payment = "paid";
  rows = await invoiceQueue(shop);
  read = await readOdooInvoices(shop, rows, rpc);
  assert.equal(await applyOdooFacts(shop, rows, read), 1);
  stored = await db.quoteDecision.findUniqueOrThrow({ where: { id: d.id } });
  assert.ok(stored.paidAt);
  // Rien à reporter la fois suivante.
  rows = await invoiceQueue(shop);
  assert.equal(await applyOdooFacts(shop, rows, await readOdooInvoices(shop, rows, rpc)), 0);
  assert.ok(calls.every((c) => c[1] === "search_read"));
});

test("Odoo en panne : repli, rien n'est reporté", async () => {
  const { d } = await decision("signed");
  const rows = (await invoiceQueue(shop)).filter((r) => r.id === d.id);
  const read = await readOdooInvoices(shop, rows, (async () => {
    throw Error("injoignable");
  }) as OdooRpc);
  assert.equal(read.available, false);
  assert.equal(await applyOdooFacts(shop, rows, read), 0);
});

test("Créer la facture dans Odoo : coupé tant que l'automatisation est désactivée", async () => {
  const { d } = await decision("signed");
  delete process.env.ODOO_AUTOMATION_ENABLED;
  await assert.rejects(
    () => requestOdooInvoice(shop, d.id, null),
    /pas activé/,
  );
  assert.equal(await db.billingRequest.count({ where: { quote: { shop } } }), 0);
});

test.after(async () => {
  await db.quoteDecision.deleteMany({ where: { quote: { shop } } });
  await db.revision.deleteMany({ where: { quote: { shop } } });
  await db.quote.deleteMany({ where: { shop } });
  await db.$disconnect();
});
