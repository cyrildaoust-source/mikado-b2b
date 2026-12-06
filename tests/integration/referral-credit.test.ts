import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { creditOf, creditPreview, payOutCredit } from "../../app/services/referral.server";
import {
  addCredit,
  invoiceQueue,
  markInvoiced,
  markPaid,
} from "../../app/services/decision.server";

// Crédit de parrainage déduit des factures (Cyril, 03/12/2026) : jamais deux
// fois, jamais plus que la facture, rendu par un avoir, jamais modifiable.

const shop = `credit-${Date.now()}.local`;
const mail = () => `c-${Date.now()}-${Math.random()}@test.be`;
const due = "2027-01-31";
const today = () => new Date().toISOString().slice(0, 10);

const user = (data: { name: string; referredById?: number }) =>
  db.user.create({ data: { email: mail(), role: "architect", ...data } });

/** Devis contresigné (ou facturé) d'un architecte, facturé au prix pro. */
async function decision(
  ownerId: number,
  merchandisePro: number,
  opts: {
    status?: string;
    delivery?: number;
    kind?: "architect" | "direct";
  } = {},
) {
  const q = await db.quote.create({
    data: {
      shop,
      title: `Projet ${merchandisePro}`,
      customer: "",
      state: "{}",
      ownerId,
    },
  });
  const rev = await db.revision.create({
    data: { quoteId: q.id, version: 1, state: "{}" },
  });
  const delivery = opts.delivery ?? 0;
  return db.quoteDecision.create({
    data: {
      quoteId: q.id,
      revisionId: rev.id,
      status: opts.status ?? "signed",
      choices: "{}",
      clientFirstName: "A",
      clientLastName: "B",
      net: 0,
      tax: 0,
      gross: 0,
      deadline: new Date(),
      architectSignedAt: new Date(),
      billing: JSON.stringify({
        kind: opts.kind ?? "architect",
        merchandisePro,
        delivery,
        net: merchandisePro + delivery,
      }),
    },
  });
}

/** Le filleul achète pour `merch`, facturé et payé : commission acquise au parrain. */
async function filleulPays(filleulId: number, merch: number) {
  const d = await decision(filleulId, merch, { status: "invoiced" });
  await markPaid(shop, d.id, null, today());
  return d;
}

const balance = async (id: number) => (await creditOf(id)).balance;
const status = async (id: number) =>
  (await db.quoteDecision.findUniqueOrThrow({ where: { id } })).status;

test("crédit déduit une seule fois, plafonné à la facture, montant vu exigé", async () => {
  const p = await user({ name: "Paula Parrain" });
  const f = await user({ name: "Fred Filleul", referredById: p.id });
  // 5 000 € payés par le filleul : 2 % → 100 € de crédit.
  await filleulPays(f.id, 500000);

  const small = await decision(p.id, 3000); // facture de 30 €
  const big = await decision(p.id, 200000, { delivery: 10000 }); // 2 100 €

  // La page « À facturer » répartit le crédit dans l'ordre de la file, chaque
  // facture plafonnée (constat 39 : jamais deux fois le même crédit proposé).
  const rows = await invoiceQueue(shop);
  assert.equal(rows.find((r) => r.id === small.id)!.referralCredit, 3000);
  assert.equal(rows.find((r) => r.id === big.id)!.referralCredit, 7000);

  // Montant différent de celui calculé : refus, et rien ne change.
  await assert.rejects(() => markInvoiced(shop, small.id, null, due, 0), /a changé/);
  assert.equal(await status(small.id), "signed");
  assert.equal(await db.referralStatement.count({ where: { referrerId: p.id } }), 0);

  // Facture de 30 € : 30 € déduits, le relevé est établi au passage.
  assert.equal(await markInvoiced(shop, small.id, null, due, 3000), 3000);
  assert.equal(await db.referralStatement.count({ where: { referrerId: p.id } }), 1);
  assert.equal(await balance(p.id), 7000);

  // Double facturation de la même ligne : refusée, un seul crédit.
  await assert.rejects(() => markInvoiced(shop, small.id, null, due, 3000), /déjà été traitée/);
  await assert.rejects(() => markInvoiced(shop, small.id, null, due, 0), /déjà été traitée/);
  assert.equal(await db.referralCreditUse.count({ where: { decisionId: small.id } }), 1);

  // Un montant vu ailleurs (100 €) reste refusé ; la page montre 70 €.
  await assert.rejects(() => markInvoiced(shop, big.id, null, due, 10000), /a changé/);
  assert.equal((await invoiceQueue(shop)).find((r) => r.id === big.id)!.referralCredit, 7000);
  assert.equal(await markInvoiced(shop, big.id, null, due, 7000), 7000);
  assert.equal(await balance(p.id), 0);

  // Plus de crédit : la facture suivante passe sans déduction.
  const next = await decision(p.id, 50000);
  assert.equal(await creditPreview(shop, p.id, 50000), 0);
  assert.equal(await markInvoiced(shop, next.id, null, due, 0), 0);
  assert.equal(await db.referralCreditUse.count({ where: { decisionId: next.id } }), 0);
});

test("deux facturations en même temps : le crédit ne part qu'une fois", async () => {
  const p = await user({ name: "Paul Parrain" });
  const f = await user({ name: "Flore Filleule", referredById: p.id });
  await filleulPays(f.id, 250000); // 50 €
  const a = await decision(p.id, 100000);
  const b = await decision(p.id, 100000);
  const results = await Promise.allSettled([
    markInvoiced(shop, a.id, null, due, 5000),
    markInvoiced(shop, b.id, null, due, 5000),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(await db.referralCreditUse.count({ where: { referrerId: p.id } }), 1);
  assert.equal(await balance(p.id), 0);
  // Celle qui a été refusée est toujours à facturer, sans crédit désormais.
  const left = [a, b].find((d, i) => results[i].status === "rejected")!;
  assert.equal(await status(left.id), "signed");
  assert.equal(await markInvoiced(shop, left.id, null, due, 0), 0);
});

test("la base refuse un second crédit, une modification ou une suppression", async () => {
  const p = await user({ name: "Pia Parrain" });
  const f = await user({ name: "Félix Filleul", referredById: p.id });
  await filleulPays(f.id, 500000);
  const d = await decision(p.id, 20000);
  await markInvoiced(shop, d.id, null, due, 10000);
  const use = await db.referralCreditUse.findFirstOrThrow({
    where: { decisionId: d.id },
  });
  await assert.rejects(() =>
    db.referralCreditUse.create({
      data: { referrerId: p.id, kind: "invoice", decisionId: d.id, amount: 1 },
    }),
  );
  await assert.rejects(
    () =>
      db.referralCreditUse.update({
        where: { id: use.id },
        data: { amount: 1 },
      }),
    /figée/,
  );
  await assert.rejects(
    () => db.referralCreditUse.delete({ where: { id: use.id } }),
    /ne se supprime pas/,
  );
  await assert.rejects(() =>
    db.referralCreditUse.create({
      data: { referrerId: p.id, kind: "invoice", amount: 0, decisionId: null },
    }),
  );
});

test("avoir sur une facture créditée : le crédit suit ce qui reste facturé", async () => {
  const p = await user({ name: "Pierre Parrain" });
  const f = await user({ name: "Fanny Filleule", referredById: p.id });
  await filleulPays(f.id, 1000000); // 200 €
  // Facture de 105 € (100 € de marchandise + 5 % de livraison), crédit de 105 €.
  const d = await decision(p.id, 10000, { delivery: 500 });
  assert.equal(await markInvoiced(shop, d.id, null, due, 10500), 10500);
  assert.equal(await balance(p.id), 9500);

  // Avoir de 60 € de marchandise : il reste 42 € facturés, le crédit y est ramené.
  assert.equal(await addCredit(shop, d.id, 6000), 4200);
  assert.equal(await balance(p.id), 9500 + 6300);
  const uses = await db.referralCreditUse.findMany({
    where: { decisionId: d.id },
    orderBy: { id: "asc" },
  });
  assert.deepEqual(
    uses.map((u) => [u.amount, u.cancelledAt !== null]),
    [
      [10500, true],
      [4200, false],
    ],
  );

  // Avoir total (facture annulée) : tout le crédit revient.
  assert.equal(await addCredit(shop, d.id, 4000), 0);
  assert.equal(await balance(p.id), 20000);
  assert.equal(
    await db.referralCreditUse.count({
      where: { decisionId: d.id, cancelledAt: null },
    }),
    0,
  );
  // Une utilisation annulée ne se rouvre pas.
  await assert.rejects(
    () =>
      db.referralCreditUse.update({
        where: { id: uses[0].id },
        data: { cancelledAt: null },
      }),
    /déjà annulée/,
  );
});

test("avoir chez le filleul après crédit : déduit du crédit suivant", async () => {
  const p = await user({ name: "Pascal Parrain" });
  const f = await user({ name: "Fiona Filleule", referredById: p.id });
  const sale = await filleulPays(f.id, 500000); // 100 €
  const first = await decision(p.id, 500000);
  assert.equal(await markInvoiced(shop, first.id, null, due, 10000), 10000);

  // Le filleul reçoit un avoir de 2 500 € : 50 € de commission tombent.
  await addCredit(shop, sale.id, 250000);
  // Le parrain doit 50 € : rien sur la facture suivante.
  const second = await decision(p.id, 500000);
  assert.equal(await creditPreview(shop, p.id, 500000), 0);
  assert.equal(await markInvoiced(shop, second.id, null, due, 0), 0);
  assert.equal(await balance(p.id), -5000);

  // Une nouvelle vente de 100 € de commission ne laisse que 50 € à déduire.
  await filleulPays(f.id, 500000);
  const third = await decision(p.id, 500000);
  assert.equal(await creditPreview(shop, p.id, 500000), 5000);
  assert.equal(await markInvoiced(shop, third.id, null, due, 5000), 5000);
  assert.equal(await balance(p.id), 0);
});

test("pas de crédit sur une facture adressée au client ; solde versé une fois", async () => {
  const p = await user({ name: "Prune Parrain" });
  const f = await user({ name: "Fabien Filleul", referredById: p.id });
  await filleulPays(f.id, 500000);
  const direct = await decision(p.id, 50000, { kind: "direct" });
  assert.equal((await invoiceQueue(shop)).find((r) => r.id === direct.id)!.referralCredit, 0);
  await assert.rejects(() => markInvoiced(shop, direct.id, null, due, 10000), /a changé/);
  assert.equal(await markInvoiced(shop, direct.id, null, due, 0), 0);

  // Fin d'année : le crédit inutilisé, relevé au passage, est versé une fois.
  assert.equal(await creditPreview(shop, p.id, 10 ** 9), 10000);
  await assert.rejects(() => payOutCredit(shop, p.id, null, ""), /Indiquez/);
  assert.equal(await payOutCredit(shop, p.id, null, "Virement du 31/12"), 10000);
  assert.equal(await balance(p.id), 0);
  assert.equal(await creditPreview(shop, p.id, 10 ** 9), 0);
  await assert.rejects(() => payOutCredit(shop, p.id, null, "Virement"), /Aucun crédit/);
});
