import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { loadFeed } from "../../app/services/account.server";

// Audit, constat 60 : plus de 200 dossiers ; un règlement, un avoir et un
// crédit sur un dossier ancien restent dans le journal, paginé sur l'ensemble.
const shop = `feed-${Date.now()}.local`;
const now = new Date("2026-12-06T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);

test("journal du compte : dossier ancien, règlement, avoir, crédit, pagination", async () => {
  const u = await db.user.create({
    data: {
      email: `feed-${Date.now()}@test.be`,
      name: "Archi Feed",
      role: "architect",
    },
  });
  const old = await db.quote.create({
    data: {
      shop,
      title: "Ancien projet",
      customer: "Famille Ancienne",
      state: "{}",
      ownerId: u.id,
      status: "accepted",
    },
  });
  const rev = await db.revision.create({
    data: { quoteId: old.id, version: 1, state: "{}", sentAt: ago(400) },
  });
  const dec = await db.quoteDecision.create({
    data: {
      quoteId: old.id,
      revisionId: rev.id,
      status: "invoiced",
      choices: "{}",
      clientFirstName: "A",
      clientLastName: "B",
      net: 100000,
      tax: 21000,
      gross: 121000,
      deadline: ago(390),
      acceptedAt: ago(395),
      architectSignedAt: ago(394),
      invoicedAt: ago(300),
      paidAt: ago(2),
      creditedAt: ago(1),
      creditedMerchandise: 12000,
    },
  });
  await db.referralCreditUse.create({
    data: {
      referrerId: u.id,
      kind: "invoice",
      decisionId: dec.id,
      amount: 5000,
      createdAt: ago(3),
    },
  });
  // 210 dossiers plus récents, chacun envoyé dans la fenêtre.
  for (let i = 0; i < 210; i++) {
    const q = await db.quote.create({
      data: {
        shop,
        title: `Projet ${i}`,
        customer: `Client ${i}`,
        state: "{}",
        ownerId: u.id,
      },
    });
    await db.revision.create({
      data: {
        quoteId: q.id,
        version: 1,
        state: "{}",
        sentAt: ago(5 + (i % 60)),
      },
    });
  }
  // L'ancien dossier est le moins récemment modifié.
  await db.$executeRaw`UPDATE "Quote" SET "updatedAt" = ${ago(300)} WHERE id = ${old.id}`;

  const first = await loadFeed(shop, u.id, now, 1);
  assert.equal(first.total, 213, "210 envois + règlement + avoir + crédit");
  assert.equal(first.pages, 1);
  assert.equal(first.events.length, 30);
  assert.equal(first.more, true);
  assert.equal(first.windowDays, 90);
  assert.deepEqual(
    first.events
      .slice(0, 3)
      .map((e) => [e.kind, e.quoteId, e.text.replace(/\s/g, " ")]),
    [
      ["credited", old.id, "Avoir sur la marchandise : 120,00 € HTVA au total"],
      ["paid", old.id, "Facture réglée, notée par Mikado Deco"],
      [
        "credit",
        old.id,
        "Crédit de parrainage de 50,00 € déduit de la facture",
      ],
    ],
  );
  // « Voir plus » : chaque tranche reprend la précédente et ajoute la suivante,
  // sans doublon ni trou, ordre décroissant ; la dernière dit qu'il n'en reste plus.
  const all = (await loadFeed(shop, u.id, now, 8)).events;
  assert.equal(all.length, 213);
  assert.deepEqual(
    (await loadFeed(shop, u.id, now, 2)).events,
    all.slice(0, 60),
  );
  assert.equal((await loadFeed(shop, u.id, now, 7)).more, true);
  assert.equal((await loadFeed(shop, u.id, now, 8)).more, false);
  assert.equal(
    new Set(all.map((e) => `${e.quoteId}-${e.kind}-${e.at}-${e.text}`)).size,
    213,
  );
  for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].at >= all[i].at);
  // Tranche hors limites : ramenée à la dernière.
  assert.equal((await loadFeed(shop, u.id, now, 99)).pages, 8);
  // Filtre par auteur : Mikado Deco (règlement, avoir, crédit), l'architecte (envois).
  assert.equal((await loadFeed(shop, u.id, now, 1, "mikado")).total, 3);
  const mine = await loadFeed(shop, u.id, now, 2, "vous");
  assert.equal(mine.total, 210);
  assert.ok(mine.events.every((e) => e.kind === "sent"));
  // Un autre compte ne voit rien de ce dossier.
  const other = await db.user.create({
    data: {
      email: `feed2-${Date.now()}@test.be`,
      name: "Autre",
      role: "architect",
    },
  });
  assert.equal((await loadFeed(shop, other.id, now)).total, 0);
});
