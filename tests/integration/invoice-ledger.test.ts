import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import {
  creditOf,
  payOutCredit,
  releaseCredit,
  reserveCredit,
} from "../../app/services/referral.server";
import {
  addCredit,
  currentDecision,
  invoiceQueue,
  markInvoiced,
  markPaid,
} from "../../app/services/decision.server";
import { adminKpis } from "../../app/services/admin-home.server";
import { reconcileAccounting } from "../../app/services/accounting.server";
import { emptyQuote } from "../../app/domain/quote";

const valid = JSON.stringify({ ...emptyQuote(), project: "Projet" });

const shop = `ledger-${Date.now()}.local`;
const mail = () => `l-${Date.now()}-${Math.random()}@test.be`;
const due = "2027-01-31";
const today = () => new Date().toISOString().slice(0, 10);
const user = (data: { name: string; referredById?: number }) =>
  db.user.create({ data: { email: mail(), role: "architect", ...data } });

async function decision(
  ownerId: number,
  net: number,
  status = "signed",
  acceptedAt = new Date(),
  where = shop,
) {
  const q = await db.quote.create({
    data: {
      shop: where,
      number: `MD-T-${Math.random().toString(36).slice(2, 8)}`,
      title: `Projet ${net}`,
      customer: "",
      state: "{}",
      ownerId,
    },
  });
  const rev = await db.revision.create({
    data: { quoteId: q.id, version: 1, state: valid },
  });
  return db.quoteDecision.create({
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
      acceptedAt,
      billing: JSON.stringify({
        kind: "architect",
        merchandisePro: net,
        delivery: 0,
        net,
      }),
    },
  });
}
async function filleulPays(filleulId: number, merch: number, where = shop) {
  const d = await decision(filleulId, merch, "invoiced", new Date(), where);
  await markPaid(where, d.id, null, today());
}

test("crédit : une seule proposition, réservation, libération, versement sans le réservé", async () => {
  const p = await user({ name: "Paula" });
  const f = await user({ name: "Fred", referredById: p.id });
  await filleulPays(f.id, 500000);
  const a = await decision(p.id, 50000, "signed", new Date(Date.now() - 2000));
  const b = await decision(p.id, 50000, "signed", new Date(Date.now() - 1000));
  let rows = await invoiceQueue(shop);
  const at = (id: number) => rows.find((r) => r.id === id)!;
  assert.deepEqual(
    [at(a.id).referralCredit, at(b.id).referralCredit],
    [10000, 0],
  );

  await assert.rejects(() => reserveCredit(shop, a.id, 5000, null), /a changé/);
  assert.equal(await reserveCredit(shop, a.id, 10000, null), 10000);
  rows = await invoiceQueue(shop);
  assert.equal(at(a.id).creditReserved, true);
  assert.equal(at(b.id).referralCredit, 0);
  await assert.rejects(
    () => payOutCredit(shop, p.id, null, "Virement"),
    /Aucun crédit/,
  );

  await releaseCredit(shop, a.id);
  rows = await invoiceQueue(shop);
  assert.deepEqual(
    [at(a.id).referralCredit, at(a.id).creditReserved, at(b.id).referralCredit],
    [10000, false, 0],
  );

  assert.equal(await markInvoiced(shop, b.id, null, due, 0, "F-T-0002"), 0);
  await reserveCredit(shop, a.id, 10000, null);
  assert.equal(
    await markInvoiced(shop, a.id, null, due, 10000, "F-T-0001"),
    10000,
  );
  assert.equal(
    await db.referralCreditUse.count({
      where: { decisionId: a.id, cancelledAt: null },
    }),
    1,
  );
  const credit = await creditOf(p.id);
  assert.equal(credit.balance, 0);
  assert.deepEqual([credit.deducted, credit.paidOut], [10000, 0]);
  assert.match(
    credit.uses.find((u) => !u.cancelledAt)!.label,
    /^Facture F-T-0001 · devis MD-T-/,
  );
  await assert.rejects(() => releaseCredit(shop, a.id), /avoir/);
});

test("facture : numéro comptable unique, panneau du devis, recherche après 30 jours", async () => {
  const p = await user({ name: "Paul" });
  const f = await user({ name: "Flore", referredById: p.id });
  await filleulPays(f.id, 500000);
  const d = await decision(p.id, 100000);
  const other = await decision(p.id, 20000);
  await markInvoiced(shop, d.id, null, due, 10000, "F-T-0100");
  await assert.rejects(
    () => markInvoiced(shop, other.id, null, due, 0, "F-T-0100"),
    /déjà reliée/,
  );
  assert.equal(
    (await db.quoteDecision.findUniqueOrThrow({ where: { id: other.id } }))
      .status,
    "signed",
  );
  await addCredit(shop, d.id, 20000);
  await markPaid(shop, d.id, null, today());

  const c = (await currentDecision(d.quoteId))!;
  assert.equal(c.invoiceNumber, "F-T-0100");
  assert.ok(c.paidAt);
  assert.deepEqual(
    [c.balance!.creditNotes, c.balance!.referral, c.balance!.due],
    [20000, 10000, 70000],
  );

  await db.quoteDecision.update({
    where: { id: d.id },
    data: { paidAt: new Date(Date.now() - 40 * 86400_000) },
  });
  assert.equal(
    (await invoiceQueue(shop)).some((r) => r.id === d.id),
    false,
  );
  const found = await invoiceQueue(shop, "f-t-0100");
  assert.deepEqual(
    found.map((r) => r.id),
    [d.id],
  );
  assert.equal((await invoiceQueue(shop, "Projet 100000")).length, 1);
  await addCredit(shop, d.id, 10000);
});

test("rapprochement comptable : écarts notés, rien d'autre ne change", async () => {
  const p = await user({ name: "Pia" });
  const ok = await decision(p.id, 50000);
  const cancelled = await decision(p.id, 60000);
  const unnumbered = await decision(p.id, 70000);
  await markInvoiced(shop, ok.id, null, due, 0, "F-R-1");
  await markInvoiced(shop, cancelled.id, null, due, 0, "F-R-2");
  await markInvoiced(shop, unnumbered.id, null, due, 0);
  const csv =
    "Number,Untaxed Amount,Status,Payment Status\nF-R-1,500.00,Posted,Not Paid\nF-R-2,600.00,Cancelled,Not Paid\nF-X-9,10.00,Posted,Paid\n";
  const r = await reconcileAccounting(shop, csv, "user:1");
  assert.equal(r.exportRows, 3);
  const issue = async (id: number) =>
    (await db.quoteDecision.findUniqueOrThrow({ where: { id } }))
      .accountingIssue;
  assert.equal(await issue(ok.id), "");
  assert.equal(await issue(cancelled.id), "Annulée en comptabilité");
  assert.equal(
    await issue(unnumbered.id),
    "Numéro comptable manquant dans Mikado Pro",
  );
  const row = await db.quoteDecision.findUniqueOrThrow({
    where: { id: cancelled.id },
  });
  assert.deepEqual(
    [row.status, row.paidAt, row.creditedMerchandise],
    ["invoiced", null, 0],
  );
  assert.ok(
    await db.auditLog.findFirst({
      where: { kind: "accounting.reconcile", shop },
    }),
  );
  await assert.rejects(
    () => reconcileAccounting(shop, "a;b\n", null),
    /Colonne du numéro|Aucune facture/,
  );
});

test("file à facturer : calcul groupé par architecte", async () => {
  const sizes: Record<number, number> = {};
  const local = `${shop}-perf`;
  const owners = await Promise.all(
    [1, 2, 3, 4, 5].map((i) => user({ name: `Bureau ${i}` })),
  );
  for (const o of owners) {
    const f = await user({ name: `Filleul ${o.id}`, referredById: o.id });
    await filleulPays(f.id, 100000, local);
  }
  let made = 0;
  for (const n of [10, 100, 500]) {
    while (made < n) {
      const o = owners[made % owners.length];
      const q = await db.quote.create({
        data: {
          shop: local,
          title: "P",
          customer: "",
          state: "{}",
          ownerId: o.id,
        },
      });
      const rev = await db.revision.create({
        data: { quoteId: q.id, version: 1, state: "{}" },
      });
      await db.quoteDecision.create({
        data: {
          quoteId: q.id,
          revisionId: rev.id,
          status: "signed",
          choices: "{}",
          clientFirstName: "A",
          clientLastName: "B",
          net: 0,
          tax: 0,
          gross: 0,
          deadline: new Date(),
          billing: JSON.stringify({
            kind: "architect",
            merchandisePro: 1000,
            net: 1000,
          }),
        },
      });
      made++;
    }
    const t = performance.now();
    const rows = (await invoiceQueue(local)).filter(
      (r) => r.status === "signed",
    );
    sizes[n] = Math.round(performance.now() - t);
    assert.equal(rows.length, n);
    for (const o of owners) {
      const total = rows
        .filter((r) => r.firm === o.name)
        .reduce((s, r) => s + r.referralCredit, 0);
      assert.equal(total, 2000);
    }
  }
  console.log(
    `[mesure constat 78] file à facturer : ${JSON.stringify(sizes)} ms`,
  );
  assert.ok(sizes[500] < 15000);
});

test("file à facturer et indicateurs partagent le périmètre et les montants HTVA", async () => {
  const local = "filtre-" + shop;
  const owner = await user({ name: "Atelier de la Forêt" });
  const now = new Date();
  const day = 86400_000;
  const before = new Date(now.getTime() - 90 * day);
  const a = await decision(owner.id, 1000, "accepted", now, local);
  const b = await decision(owner.id, 2000, "signed", now, local);
  const c = await decision(owner.id, 3000, "invoiced", now, local);
  const d = await decision(owner.id, 4000, "invoiced", before, local);
  await decision(owner.id, 5000, "signed", now, "autre-" + local);
  await db.quoteDecision.update({
    where: { id: c.id },
    data: { invoicedAt: now, clientFirstName: "Léonie" },
  });
  await db.quoteDecision.update({
    where: { id: d.id },
    data: { invoicedAt: before },
  });
  assert.deepEqual(
    (await invoiceQueue(local, "forêt", null)).map((r) => r.id),
    [d.id, a.id, b.id, c.id],
  );
  assert.deepEqual(
    (await invoiceQueue(local, "léonie")).map((r) => r.id),
    [c.id],
  );
  assert.deepEqual(
    (await invoiceQueue(local, "", null, before)).map((r) => r.id),
    [c.id],
  );
  assert.deepEqual(await invoiceQueue(local, "Projet 4000", null, before), []);
  const kpis = await adminKpis(local, 0, now, 90);
  assert.equal(kpis.toInvoice.value, 2000);
  assert.equal(kpis.invoiced.value, 3000);
  assert.equal(kpis.invoiced.previous, 4000);
  assert.equal(
    kpis.invoiced.trend.reduce((total, point) => total + point, 0),
    3000,
  );
});
