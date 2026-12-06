import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { referralForReferrer, referralOverview } from "../../app/services/referral.server";

// Audit, constat 41 : le parrain ne reçoit que des agrégats, jamais les lignes
// de vente de ses filleuls (identifiants, montants pro par dossier, dates).
const shop = `ref-priv-${Date.now()}.local`;
const mail = () => `rp-${Date.now()}-${Math.random()}@test.be`;

async function sale(ownerId: number, merchandisePro: number) {
  const q = await db.quote.create({
    data: { shop, title: "Projet confidentiel Dupont", customer: "Anne Dupont", state: "{}", ownerId },
  });
  const r = await db.revision.create({ data: { quoteId: q.id, version: 1, state: "{}" } });
  return db.quoteDecision.create({
    data: {
      quoteId: q.id, revisionId: r.id, status: "invoiced", choices: "{}",
      clientFirstName: "Anne", clientLastName: "Dupont", net: 0, tax: 0, gross: 0,
      deadline: new Date(), architectSignedAt: new Date(), invoicedAt: new Date(),
      paidAt: new Date(Date.now() - 3600_000),
      billing: JSON.stringify({ kind: "architect", merchandisePro, delivery: 0, net: merchandisePro }),
    },
  });
}

test("deux bureaux : le parrain ne reçoit que les agrégats de ses filleuls", async () => {
  const p1 = await db.user.create({ data: { email: mail(), name: "Parrain Un", role: "architect" } });
  const p2 = await db.user.create({ data: { email: mail(), name: "Parrain Deux", role: "architect" } });
  const f1 = await db.user.create({ data: { email: mail(), name: "Filleul Un", role: "architect", referredById: p1.id, referredAt: new Date() } });
  const f2 = await db.user.create({ data: { email: mail(), name: "Filleul Deux", role: "architect", referredById: p2.id, referredAt: new Date() } });
  const d1 = await sale(f1.id, 500000);
  await sale(f2.id, 300000);

  const full = await referralOverview(shop, p1.id);
  assert.ok(full.filleuls[0].lines.length >= 1, "le détail existe côté serveur");
  const sent = JSON.stringify(referralForReferrer(full));
  assert.doesNotMatch(sent, /"lines"/);
  assert.doesNotMatch(sent, /decisionId|merchandise|signedAt|paidAt/);
  assert.doesNotMatch(sent, new RegExp(`"u${f1.id}"|"${d1.id}"`));
  assert.doesNotMatch(sent, /Dupont|Filleul Deux/);
  const view = referralForReferrer(full);
  assert.equal(view.filleuls.length, 1);
  assert.equal(view.filleuls[0].name, "Filleul Un");
  assert.equal(typeof view.filleuls[0].earned, "number");
});
