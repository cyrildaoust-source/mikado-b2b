import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { acceptedHistory } from "../../app/services/classes.server";
import { loyaltyStatus } from "../../app/domain/dashboard";

// Audit, constat 74 : le chiffre de fidélité part des commandes et factures
// datées, avoirs compris, sans dépendre du rangement du dossier.
const shop = `loyalty-${Date.now()}.local`;
const now = new Date("2026-12-06T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
const billing = (cents: number) =>
  JSON.stringify({ kind: "architect", merchandisePro: cents });

async function dossier(
  ownerId: number,
  o: {
    status: string;
    pro: number;
    decision: string;
    invoicedAt?: Date;
    conversionAt?: Date;
    credited?: number;
    creditedAt?: Date;
  },
) {
  const q = await db.quote.create({
    data: {
      shop,
      title: "P",
      customer: "C",
      state: "{}",
      ownerId,
      status: o.status,
    },
  });
  const rev = await db.revision.create({
    data: { quoteId: q.id, version: 1, state: "{}" },
  });
  await db.quoteDecision.create({
    data: {
      quoteId: q.id,
      revisionId: rev.id,
      status: o.decision,
      choices: "{}",
      clientFirstName: "A",
      clientLastName: "B",
      net: o.pro,
      tax: 0,
      gross: o.pro,
      deadline: ago(100),
      billing: billing(o.pro),
      invoicedAt: o.invoicedAt ?? null,
      creditedMerchandise: o.credited ?? 0,
      creditedAt: o.creditedAt ?? null,
    },
  });
  if (o.conversionAt)
    await db.conversion.create({
      data: {
        quoteId: q.id,
        version: 1,
        status: "complete",
        preview: "{}",
        acceptedAt: o.conversionAt,
      },
    });
  return q;
}

test("fidélité : commande directe facturée, dossier archivé, avoir daté", async () => {
  const u = await db.user.create({
    data: {
      email: `loy-${Date.now()}@test.be`,
      name: "Archi",
      role: "architect",
    },
  });
  // Commande directe facturée, sans commande Shopify : compte à sa date de facture.
  await dossier(u.id, {
    status: "accepted",
    pro: 300000,
    decision: "invoiced",
    invoicedAt: ago(40),
  });
  // Commande créée puis dossier archivé : garde son chiffre.
  await dossier(u.id, {
    status: "archived",
    pro: 500000,
    decision: "invoiced",
    invoicedAt: ago(20),
    conversionAt: ago(30),
    credited: 100000,
    creditedAt: ago(5),
  });
  // Contresigné mais ni commandé ni facturé : ne compte pas encore.
  await dossier(u.id, { status: "accepted", pro: 900000, decision: "signed" });
  // Rouvert : ne compte pas.
  await dossier(u.id, {
    status: "draft",
    pro: 700000,
    decision: "reopened",
    invoicedAt: ago(10),
  });

  const items = (await acceptedHistory(shop, u.id, now)).get(u.id)!;
  assert.deepEqual(
    items.map((i) => [i.at.toISOString().slice(0, 10), i.amount]).sort(),
    [
      [ago(40).toISOString().slice(0, 10), 300000],
      [ago(30).toISOString().slice(0, 10), 500000],
      [ago(5).toISOString().slice(0, 10), -100000],
    ].sort(),
  );

  // Palier à 8 000 € : atteint avant l'avoir, gardé ensuite par la garantie.
  const classes = [
    { id: 1, name: "Base", discount: 10, threshold: 0 },
    { id: 2, name: "Or", discount: 20, threshold: 800000 },
  ];
  const before = loyaltyStatus(classes, null, items, null, ago(10));
  assert.equal(before.current?.name, "Or");
  const after = loyaltyStatus(classes, null, items, null, now);
  assert.equal(
    after.current?.name,
    "Or",
    "palier atteint, garanti malgré l'avoir",
  );
  assert.ok(
    after.guarantee,
    "l'avoir fait passer sous le seuil : la garantie s'affiche",
  );

  // Archiver ou restaurer ne change rien au chiffre.
  await db.quote.updateMany({
    where: { shop, ownerId: u.id },
    data: { status: "archived" },
  });
  const again = (await acceptedHistory(shop, u.id, now)).get(u.id)!;
  assert.equal(
    again.reduce((s, i) => s + i.amount, 0),
    700000,
  );
});
