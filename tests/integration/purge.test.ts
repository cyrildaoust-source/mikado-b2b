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
