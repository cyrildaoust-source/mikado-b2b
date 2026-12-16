import test from "node:test";
import assert from "node:assert/strict";
import { createStaticHandler } from "react-router";
import db from "../../app/db.server";
import { loader, type SearchResult } from "../../app/routes/app.recherche";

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
  const { queryRoute } = createStaticHandler([{ path: "/app/recherche", loader }]);

  const search = async () => {
    const response = await queryRoute(new Request("http://localhost/app/recherche?q=Loft%20Palette"));
    assert.ok(response instanceof Response);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const result: SearchResult = await response.json();

    return result.quotes;
  };

  process.env.APP_DEMO_MODE = "true";
  delete process.env.APP_DEMO_AS;
  const admin = await search();
  assert.equal(admin.length, 2);
  assert.equal(admin.find((q) => q.customer === quote.customer)?.owner, owner.name);

  process.env.APP_DEMO_AS = owner.email;
  const architect = await search();
  assert.equal(architect.length, 1);
  assert.equal(architect[0].customer, quote.customer);
  assert.ok(!("owner" in architect[0]));
});
