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
import { reconcileAccounting } from "../../app/services/accounting.server";
import { emptyQuote } from "../../app/domain/quote";

const valid = JSON.stringify({ ...emptyQuote(), project: "Projet" });

// Constats 38, 39, 40, 78 et 84 : facture de Mikado Deco à l'architecte.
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
  await filleulPays(f.id, 500000); // 2 % : 100 €
  const a = await decision(p.id, 50000, "signed", new Date(Date.now() - 2000));
  const b = await decision(p.id, 50000, "signed", new Date(Date.now() - 1000));
  let rows = await invoiceQueue(shop);
  const at = (id: number) => rows.find((r) => r.id === id)!;
  assert.deepEqual(
    [at(a.id).referralCredit, at(b.id).referralCredit],
    [10000, 0],
  );

  // Réserver sur A, avant d'établir la facture : B reste à 0, le solde est bloqué.
  await assert.rejects(() => reserveCredit(shop, a.id, 5000, null), /a changé/);
  assert.equal(await reserveCredit(shop, a.id, 10000, null), 10000);
  rows = await invoiceQueue(shop);
  assert.equal(at(a.id).creditReserved, true);
  assert.equal(at(b.id).referralCredit, 0);
  await assert.rejects(
    () => payOutCredit(shop, p.id, null, "Virement"),
    /Aucun crédit/,
  );

  // Libérer : B n'en profite pas tant que A est devant ; A le retrouve.
  await releaseCredit(shop, a.id);
  rows = await invoiceQueue(shop);
  assert.deepEqual(
    [at(a.id).referralCredit, at(a.id).creditReserved, at(b.id).referralCredit],
    [10000, false, 0],
  );

  // Facturer B d'abord, sans crédit (comme affiché), puis A avec réservation reprise.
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
  // Constat 44 : déduit et versé séparés, chaque mouvement relié à sa facture.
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
  // 1 000 € facturés, avoir de 200 €, crédit de 100 € : 700 € réglés.
  assert.deepEqual(
    [c.balance!.creditNotes, c.balance!.referral, c.balance!.due],
    [20000, 10000, 70000],
  );

  // Payée il y a 40 jours : hors de la liste, retrouvée par la recherche.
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
  // Un avoir tardif se note encore sur la facture retrouvée.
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
  // Aucun statut, paiement ni avoir modifié d'après l'export.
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

// Constat 78 : un calcul de crédit par architecte, pas par ligne. Mesure sur 10,
// 100 et 500 décisions de cinq bureaux ; le temps reste borné.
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
    // Le crédit de 20 € de chaque bureau n'est proposé qu'une fois au total.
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
