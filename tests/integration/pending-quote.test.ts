import assert from "node:assert/strict";
import test from "node:test";
import db from "../../app/db.server";
import { pendingPrice } from "../../app/domain/manual-fields";
import { manualPrice } from "../../app/domain/manual-pricing";
import { emptyQuote, quoteSchema, readState } from "../../app/domain/quote";
import { publishQuote } from "../../app/services/conversion.server";
import { orderDirect } from "../../app/services/decision.server";
import { saveFirm } from "../../app/services/firm.server";
import { createQuote, saveQuote } from "../../app/services/quotes.server";
import { createShare } from "../../app/services/share.server";

test("un prix en attente autorise la sauvegarde, puis le prix reçu débloque la publication", async () => {
  const shop = `pending-${Date.now()}.local`;
  const u = await db.user.create({
    data: { email: `archi@${shop}`, name: "Archi", role: "architect" },
  });
  await saveFirm(u.id, {
    name: "Atelier", legalForm: "PP", legacyAddress: "Rue 1", vat: "BE1", phone: "",
    email: "", website: "", iban: "BE68539007547034",
  });
  const q = await createQuote(shop, emptyQuote(), u.id);
  const product = { id: "p", name: "Cloisons", qty: 1, discount: 0, vatRate: 21, ...pendingPrice() };
  const state = quoteSchema.parse({
    ...emptyQuote(), client: "Client fictif",
    groups: [{ id: "g", section: "Travaux", selected: "p", items: [product] }],
  });
  const version = await saveQuote(shop, q.id, 1, state);
  const revision = await db.revision.findUniqueOrThrow({
    where: { quoteId_version: { quoteId: q.id, version } },
  });
  const saved = readState(revision.state);
  assert.ok(saved && saved.groups[0].items[0].pendingQuote);
  await assert.rejects(() => publishQuote(shop, q.id, version, null), /Vérifiez les prix/);
  await assert.rejects(() => createShare(shop, q.id, version, u.id), /Figez/);
  await assert.rejects(() => orderDirect(shop, q.id, version,
    { id: u.id, role: "architect", name: u.name },
    { firstName: "Archi", lastName: "Test", terms: "on", firm: "on" },
  ), /Figez/);

  Object.assign(saved.groups[0].items[0], { pendingQuote: undefined, ...manualPrice("net", 90000).patch });
  const priced = await saveQuote(shop, q.id, version, saved);
  await publishQuote(shop, q.id, priced, null);
  const revisions = await db.revision.findMany({
    where: { quoteId: q.id, publishedNumber: { not: null } },
  });
  assert.deepEqual(revisions.map((r) => r.version), [priced]);
});
