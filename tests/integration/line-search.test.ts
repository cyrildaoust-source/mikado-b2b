import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema } from "../../app/domain/quote";
import { createQuote, listQuotes } from "../../app/services/quotes.server";

// Constat 58 : un SKU présent dans plusieurs révisions et deux bureaux.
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
  // Chez A, un second devis n'a plus le SKU que dans sa révision R1 envoyée.
  const qa2 = await createQuote(shop, state("Villa A", "DUNE-BOU-01"), a.id);
  await db.revision.update({ where: { quoteId_version: { quoteId: qa2.id, version: 1 } }, data: { publishedNumber: 1 } });
  await db.quote.update({ where: { id: qa2.id }, data: { state: JSON.stringify(state("Villa A", "AUTRE")) } });
  // Un devis illisible ne casse pas la recherche.
  const broken = await createQuote(shop, state("Cassé", "X"), a.id);
  await db.quote.update({ where: { id: broken.id }, data: { state: '{"groups": [' } });

  const ofA = await listQuotes(shop, "dune-bou-01", "all", 1, a.id);
  assert.deepEqual(ofA.quotes.map((q) => q.id).sort(), [qa.id, qa2.id].sort());
  const ofB = await listQuotes(shop, "DUNE-BOU-01", "all", 1, b.id);
  assert.equal(ofB.total, 1);
  assert.ok(!ofB.quotes.some((q) => q.ownerId === a.id));
  // Marque et modèle aussi ; un terme absent des lignes ne remonte rien.
  assert.equal((await listQuotes(shop, "atelier nord", "all", 1, a.id)).total, 2);
  assert.equal((await listQuotes(shop, "Séjour", "all", 1, a.id)).total, 0);
  // Ancienne recherche intacte : nom du projet.
  assert.equal((await listQuotes(shop, "Villa", "all", 1, a.id)).total, 1);
});
