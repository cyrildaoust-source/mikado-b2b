import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote } from "../../app/domain/quote";
import { createQuote } from "../../app/services/quotes.server";
import { purgeQuotes } from "../../app/services/purge.server";
import { setTrackStep } from "../../app/services/tracking.server";

const shop = "purge-test.myshopify.com";

test("suivi de commande : une étape se coche et se décoche, dans sa boutique seulement", async () => {
  const q = await createQuote(shop, { ...emptyQuote(), project: "Suivi" });
  await db.conversion.create({
    data: { quoteId: q.id, version: 1, status: "complete", preview: "{}" },
  });
  const at = new Date("2026-12-02T10:00:00Z");
  assert.equal(await setTrackStep(shop, q.id, "arrivedAt", true, at), true);
  assert.equal(
    (await db.conversion.findUnique({ where: { quoteId: q.id } }))?.arrivedAt?.toISOString(),
    at.toISOString(),
  );
  assert.equal(await setTrackStep("autre.myshopify.com", q.id, "arrivedAt", false), false);
  assert.equal(await setTrackStep(shop, q.id, "arrivedAt", false), true);
  assert.equal(
    (await db.conversion.findUnique({ where: { quoteId: q.id } }))?.arrivedAt,
    null,
  );
});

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
  const n = await purgeQuotes(shop);
  assert.ok(n >= 2);
  assert.equal(await db.quote.count({ where: { shop } }), 0);
  assert.equal(await db.quoteDecision.count(), 0);
  const fresh = await createQuote(shop, emptyQuote());
  assert.match(fresh.number || "", /-0001$/);
});
