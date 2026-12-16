import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema } from "../../app/domain/quote";
import { listQuotes, QUOTES_PAGE } from "../../app/services/quotes.server";

function draft(price: number) {
  const item = lineSchema.parse({ id: "a", name: "Chaise", qty: 1, price, discount: 0, vatRate: 21 });

  return JSON.stringify({
    ...emptyQuote(),
    groups: [{ id: "g", section: "Salon", sectionId: "s", selected: item.id, syncQty: true, items: [item] }],
  });
}

test("devis : le tri global précède la pagination, données illisibles en dernier", async () => {
  const shop = "tri-devis.local";
  const amounts = Array.from({ length: QUOTES_PAGE + 2 }, (_, i) => i + 1);
  await db.quote.createMany({
    data: amounts.map((price) => ({
      shop, title: String(price), customer: "", state: draft(price),
      updatedAt: new Date(2026, 0, price),
    })),
  });
  await db.quote.create({ data: { shop, title: "Illisible", customer: "", state: "{", updatedAt: new Date(2026, 1, 1) } });
  const first = await listQuotes(shop, "", "all", 1, null, "montant-asc");
  const second = await listQuotes(shop, "", "all", 2, null, "montant-asc");
  assert.deepEqual(first.quotes.map((q) => q.title), amounts.slice(0, QUOTES_PAGE).map(String));
  assert.equal(first.more, true);
  assert.equal(second.quotes.length, 3);
  assert.deepEqual([...first.quotes, ...second.quotes].map((q) => q.title), [...amounts.map(String), "Illisible"]);
  assert.equal(second.more, false);
  const top = await listQuotes(shop, "", "all", 1, null, "montant-desc");
  const descending = await listQuotes(shop, "", "all", 2, null, "montant-desc");
  assert.equal(top.quotes.length, QUOTES_PAGE);
  assert.deepEqual([...top.quotes, ...descending.quotes].map((q) => q.title), [...amounts.map(String).reverse(), "Illisible"]);
  assert.equal((await listQuotes(shop, "", "all", 1, null, "date-asc")).quotes[0].title, "1");
  assert.equal((await listQuotes(shop)).quotes[0].title, "Illisible");
});

test("devis : les compteurs suivent la recherche et le bureau, le tri HTVA suit la décision en cours", async () => {
  const shop = "vues-devis.local";
  const { id: ownerId } = await db.user.create({ data: { email: "vues@test.be", name: "Atelier" } });
  const base = { shop, ownerId, title: "Maison", customer: "", state: draft(250) };
  await db.quote.createMany({
    data: [
      base,
      { ...base, status: "archived" },
      { ...base, status: "deleted" },
      { ...base, title: "Appartement" },
      { ...base, ownerId: null },
      { ...base, shop: "ailleurs.local" },
    ],
  });
  const published = { version: 1, state: base.state, publishedNumber: 1, pdfGeneratedAt: new Date() };
  await db.quote.create({
    data: { ...base, revisions: { create: { ...published, sentAt: new Date() } } },
  });

  const sale = await db.quote.create({
    data: { ...base, status: "accepted", state: draft(900), revisions: { create: published } },
    include: { revisions: true },
  });

  const decision = {
    quoteId: sale.id, revisionId: sale.revisions[0].id, clientFirstName: "A", clientLastName: "B",
    choices: "{}", deadline: new Date(), tax: 21, net: 100, gross: 121,
  };

  await db.quoteDecision.create({ data: decision });
  await db.quoteDecision.create({ data: { ...decision, status: "reopened", net: 500 } });
  const list = await listQuotes(shop, "Maison", "all", 1, [ownerId], "montant-asc");
  assert.equal(list.quotes[0].id, sale.id);
  assert.equal(list.quotes[0].decisions[0].net, 100);
  assert.deepEqual(list.counts, { all: 3, open: 1, sent: 1, accepted: 1, archived: 2 });
  const drafts = await listQuotes(shop, "Maison", "draft", 1, ownerId);
  assert.equal(drafts.total, 1);
  assert.deepEqual(drafts.counts, list.counts);
  assert.equal((await listQuotes(shop, "", "__proto__", 1, [])).counts.all, 0);
});
