import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { purgeQuotes } from "../../app/services/purge.server";

const shop = "purge-test.myshopify.com";

test("vider les devis : tout part, la numérotation repart à 0001", async () => {
  const q = await createQuote(shop, { ...emptyQuote(), project: "À vider" });
  const rev = await db.revision.findFirstOrThrow({ where: { quoteId: q.id } });
  await db.quoteDecision.create({
    // SAFETY: fixture partielle : le test n'exerce que ces champs.
    data: {
      quoteId: q.id,
      revisionId: rev.id,
      clientFirstName: "A",
      clientLastName: "B",
      choices: "{}",
      net: 100,
      tax: 21,
      gross: 121,
      deadline: new Date(),
    } as never,
  });
  await createQuote(shop, { ...emptyQuote(), project: "Deuxième" });
  await db.brandOrder.create({ data: { quoteId: q.id, vendor: "Vitra", orderedAt: new Date() } });
  await db.quoteFeedback.create({
    data: { quoteId: q.id, shareId: 0, revisionId: rev.id, name: "A", message: "?", choices: "{}", gross: 0 },
  });
  const n = await purgeQuotes(shop);
  assert.equal(n, 2);
  assert.equal(await db.quote.count({ where: { shop } }), 0);
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);
  assert.equal(await db.brandOrder.count({ where: { quoteId: q.id } }), 0);
  assert.equal(await db.quoteFeedback.count({ where: { quoteId: q.id } }), 0);
  // La numérotation est commune : elle ne repart à 0001 que sans aucun devis.
  const others = await db.quote.count();
  const fresh = await createQuote(shop, emptyQuote());
  if (others === 0) assert.match(fresh.number || "", /-0001$/);
  else assert.doesNotMatch(fresh.number || "", /-0001$/);
});

// Audit Mikado Pro, constat 46 : en production simulée, l'effacement est
// refusé côté serveur, même appelé directement par un administrateur, et le
// refus est tracé dans le journal indépendant. Aucun devis ne disparaît.
test("vider les devis : refusé en production, tracé, rien ne disparaît", async () => {
  const { purgeAllowed, PurgeRefused } = await import("../../app/services/purge.server");
  const s = `purge-prod-${Date.now()}.myshopify.com`;
  const q = await createQuote(s, { ...emptyQuote(), project: "À garder" });
  const saved = { node: process.env.NODE_ENV, demo: process.env.APP_DEMO_MODE, allow: process.env.MIKADO_PURGE_ALLOWED };
  process.env.NODE_ENV = "production";
  delete process.env.APP_DEMO_MODE;
  delete process.env.MIKADO_PURGE_ALLOWED;
  try {
    assert.equal(purgeAllowed(), false);
    await assert.rejects(() => purgeQuotes(s, "user:1"), PurgeRefused);
    assert.equal(await db.quote.count({ where: { id: q.id } }), 1);
    const log = await db.auditLog.findFirst({ where: { kind: "purge.refused", shop: s } });
    assert.ok(log, "refus tracé");
    // Ouverture volontaire par un opérateur : seule exception, tracée aussi.
    process.env.MIKADO_PURGE_ALLOWED = "true";
    assert.equal(purgeAllowed(), true);
  } finally {
    process.env.NODE_ENV = saved.node;
    if (saved.demo === undefined) delete process.env.APP_DEMO_MODE;
    else process.env.APP_DEMO_MODE = saved.demo;
    if (saved.allow === undefined) delete process.env.MIKADO_PURGE_ALLOWED;
    else process.env.MIKADO_PURGE_ALLOWED = saved.allow;
  }
  assert.equal(await purgeQuotes(s, "user:1"), 1);
  const done = await db.auditLog.findFirst({ where: { kind: "purge.quotes", shop: s } });
  assert.equal(JSON.parse(done!.detail).quotes, 1);
});

// Repartir de zéro suit la même règle (Cyril, 06/12/2026 : bloqué sauf interrupteur).
test("repartir de zéro : refusé en production, aucun accès supprimé", async () => {
  const { resetPro, PurgeRefused } = await import("../../app/services/purge.server");
  const u = await db.user.create({ data: { email: `keep-${Date.now()}@local`, name: "Garde", role: "architect" } });
  const saved = { node: process.env.NODE_ENV, demo: process.env.APP_DEMO_MODE, allow: process.env.MIKADO_PURGE_ALLOWED };
  process.env.NODE_ENV = "production";
  delete process.env.APP_DEMO_MODE;
  delete process.env.MIKADO_PURGE_ALLOWED;
  try {
    await assert.rejects(() => resetPro("reset-prod.myshopify.com", "user:1"), PurgeRefused);
  } finally {
    process.env.NODE_ENV = saved.node;
    if (saved.demo !== undefined) process.env.APP_DEMO_MODE = saved.demo;
    if (saved.allow !== undefined) process.env.MIKADO_PURGE_ALLOWED = saved.allow;
  }
  assert.equal(await db.user.count({ where: { id: u.id } }), 1);
  assert.ok(await db.auditLog.findFirst({ where: { kind: "reset.refused" } }));
});
