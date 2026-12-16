import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { paletteQuotes } from "../../app/services/quotes.server";

test("palette : accents, recherche littérale, devis actifs du bureau et de la boutique", async () => {
  const shop = `palette-${Date.now()}.local`;
  const membre = (name: string) => db.user.create({
    data: { name, email: `${name}@${shop}`, role: "architect" },
  });
  const a = await membre("a");
  const b = await membre("b");
  const devis = { shop, title: "Rénovation".normalize("NFD"), customer: "Société", ownerId: a.id, state: "{}" };
  const projet = await db.quote.create({ data: devis });
  await db.quote.createMany({ data: [
    { ...devis, ownerId: b.id },
    { ...devis, shop: `autre-${shop}` },
    { ...devis, status: "archived" },
    { ...devis, status: "deleted" },
  ] });
  for (const terme of ["SOCIÉTÉ", "societe", "Société".normalize("NFD"), "renovation"]) {
    assert.deepEqual((await paletteQuotes(shop, terme, a.id)).map(q => q.id), [projet.id]);
  }
  assert.equal((await paletteQuotes(shop, "societe", [a.id, b.id])).length, 2);
  assert.equal((await paletteQuotes(shop, "societe", null)).length, 2);
  assert.equal((await paletteQuotes(shop, "societe", [])).length, 0);
  assert.equal((await paletteQuotes(shop, "%_", null)).length, 0);
});
