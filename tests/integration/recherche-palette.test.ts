import test from "node:test";
import assert from "node:assert/strict";
import { createStaticHandler } from "react-router";
import db from "../../app/db.server";
import { loader, type SearchResult } from "../../app/routes/app.recherche";
import { demoProducts } from "../../app/services/catalog.server";

const { queryRoute } = createStaticHandler([{ path: "/app/recherche", loader }]);

async function search(term: string): Promise<SearchResult> {
  const response = await queryRoute(new Request(`http://localhost/app/recherche?q=${encodeURIComponent(term)}`));
  assert.ok(response instanceof Response);
  assert.equal(response.headers.get("Cache-Control"), "no-store");

  return response.json();
}

test("la palette réserve le nom de l’architecte à l’admin et filtre les devis par compte", async () => {
  const owner = await db.user.create({ data: { email: "palette@example.test", name: "Atelier" } });
  const quote = { shop: "demo.local", title: "Loft Palette", customer: "Client", state: "{}" };
  await db.quote.createMany({
    data: [
      { ...quote, ownerId: owner.id },
      { ...quote, ownerId: owner.id, status: "archived" },
      { ...quote, customer: "Autre client" },
    ],
  });
  process.env.APP_DEMO_MODE = "true";
  delete process.env.APP_DEMO_AS;
  const { quotes: admin } = await search(quote.title);
  assert.equal(admin.length, 2);
  assert.equal(admin.find((q) => q.customer === quote.customer)?.owner, owner.name);
  assert.deepEqual((await search("Autre client")).customers, ["Autre client"]);

  process.env.APP_DEMO_AS = owner.email;
  const { quotes: architect } = await search(quote.title);
  assert.equal(architect.length, 1);
  assert.equal(architect[0].customer, quote.customer);
  assert.ok(!("owner" in architect[0]));
});

test("la palette réserve les produits aux architectes et au compte boutique", async () => {
  process.env.APP_DEMO_MODE = "true";
  const product = demoProducts[0];

  const accounts = [
    { email: "admin@palette.test", role: "admin", house: false },
    { email: "shop@palette.test", role: "architect", house: true },
    { email: "atelier@palette.test", role: "architect", house: false },
  ];

  await db.user.createMany({ data: accounts.map((account) => ({ ...account, name: "Palette" })) });

  for (const account of accounts) {
    process.env.APP_DEMO_AS = account.email;
    const { products } = await search(product.title);

    if (account.role === "admin") assert.deepEqual(products, []);
    else assert.ok(products.some((p) => p.numericId === product.numericId), account.email);
  }
});
