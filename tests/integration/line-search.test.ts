import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema } from "../../app/domain/quote";
import { createQuote, listQuotes } from "../../app/services/quotes.server";

const shop = `search-${Date.now()}.local`;
const mail = () => `s-${Date.now()}-${Math.random()}@test.be`;
const state = (project: string, sku: string) => ({
  ...emptyQuote(),
  project,
  groups: [{ id: "g", section: "Séjour", sectionId: "s", selected: "a", syncQty: true,
    items: [lineSchema.parse({ id: "a", name: "Fauteuil Dune - Bouclé", sku, vendor: "Atelier Nord", qty: 1, price: 1000, discount: 0, vatRate: 21 })] }],
});

test("recherche par SKU : brouillon et révisions envoyées, bureau par bureau", async () => {
  const a = await db.user.create({ data: { email: mail(), name: "A", role: "architect" } });
  const b = await db.user.create({ data: { email: mail(), name: "B", role: "architect" } });
  const qa = await createQuote(shop, state("Maison A", "DUNE-BOU-01"), a.id);
  await createQuote(shop, state("Maison B", "DUNE-BOU-01"), b.id);
  const qa2 = await createQuote(shop, state("Villa A", "DUNE-BOU-01"), a.id);
  await db.revision.update({ where: { quoteId_version: { quoteId: qa2.id, version: 1 } }, data: { publishedNumber: 1 } });
  await db.quote.update({ where: { id: qa2.id }, data: { state: JSON.stringify(state("Villa A", "AUTRE")) } });
  const broken = await createQuote(shop, state("Cassé", "X"), a.id);
  assert.deepEqual(await db.$queryRaw`SELECT * FROM quote_catalog_links('{"groups": [')`, []);
  assert.deepEqual(await db.$queryRaw`SELECT * FROM quote_catalog_links('{"x":"\\u0000"}')`, []);
  await db.quote.update({ where: { id: broken.id }, data: { state: '{"groups": [' } });

  const ofA = await listQuotes(shop, "dune-bou-01", "all", 1, a.id);
  assert.deepEqual(ofA.quotes.map((q) => q.id).sort(), [qa.id, qa2.id].sort());
  const ofB = await listQuotes(shop, "DUNE-BOU-01", "all", 1, b.id);
  assert.equal(ofB.total, 1);
  assert.ok(!ofB.quotes.some((q) => q.ownerId === a.id));
  const nord = await listQuotes(shop, "atelier nord", "all", 1, a.id);
  assert.deepEqual(nord.quotes.map((q) => q.id).sort(), [qa.id, qa2.id, broken.id].sort());
  assert.equal((await listQuotes(shop, "Séjour", "all", 1, a.id)).total, 0);
  assert.equal((await listQuotes(shop, "Villa", "all", 1, a.id)).total, 1);
});

test("liens du catalogue synchronisés, limités à la boutique et au bureau", async () => {
  const { linkedQuoteCount } = await import("../../app/services/quotes.server");
  const user = await db.user.create({ data: { email: mail(), name: "Anne", role: "architect" } });
  const a = user.id;
  const brand = { vendor: "Atelier Nord" };
  const id = "gid://shopify/ProductVariant/42";
  const product = { product: { ...brand, productVariants: [{ id, sku: "SP-01" }] } };
  const quote = await createQuote(shop, state("Séjour", "SP-01"), a);
  const related = () => linkedQuoteCount(shop, a, product);
  assert.equal(await related(), 1);
  assert.equal(await linkedQuoteCount(shop, [], product), 0);
  assert.equal(await linkedQuoteCount(shop + ".other", a, brand), 0);
  assert.equal(await linkedQuoteCount(shop, a, { vendor: "Nord" }), 0);
  assert.equal(await linkedQuoteCount(shop, a, { product: { ...product.product, vendor: "Autre" } }), 0);
  const replacement = state("Séjour", "SP-01");
  const line = replacement.groups[0].items[0];
  line.variantId = "gid://shopify/ProductVariant/43";
  const update = (s: ReturnType<typeof emptyQuote>) => db.quote.update({ where: { id: quote.id }, data: { state: JSON.stringify(s) } });
  await update(replacement);
  assert.equal(await related(), 0, "une autre variante garde son identité malgré le même SKU");
  line.variantId = id;
  line.sku = "SP-02";
  await update(replacement);
  assert.equal(await related(), 1);
  assert.equal((await listQuotes(shop, "", "all", 1, [a], "date-desc", product)).quotes[0].id, quote.id);
  const option = { ...line, id: "opt", vendor: "Éditeur & Fils", selected: false };
  await update({ ...replacement, extras: [option, { ...option, id: "opt2" }] });
  assert.equal(await linkedQuoteCount(shop, [a], { vendor: option.vendor }), 1);
  await update({ ...replacement, extras: [], groups: [{ ...replacement.groups[0], items: [{ ...line, parts: [option] }] }] });
  assert.equal(await linkedQuoteCount(shop, a, { vendor: option.vendor }), 1);
  await update(emptyQuote());
  assert.equal(await related(), 0);
  assert.equal(await db.quoteCatalogLink.count({ where: { quoteId: quote.id } }), 0);
});
