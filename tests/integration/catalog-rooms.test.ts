import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { newQuote } from "../../app/domain/quote";
import { demoProducts } from "../../app/services/catalog.server";
import { addLineToState, lineFor, openQuotes } from "../../app/services/catalog-quote.server";
import { additionPanel, quotePanel } from "../../app/services/current-quote.server";
import { createQuote } from "../../app/services/quotes.server";

test("fiche produit : pièces du neuvième devis, limitées au bureau et aux brouillons", async () => {
  const shop = "choix-devis.local";
  const user = await db.user.create({
    data: { email: "archi@choix-devis.local", name: "Architecte", role: "architect" },
  });
  const product = demoProducts[0];
  const line = await lineFor(null, product, product.productVariants[0].id);
  const state = addLineToState(newQuote(), line, 1, { kind: "newSection", title: "Cuisine" });
  const first = await createQuote(shop, state, user.id);
  for (let i = 0; i < 8; i++) await createQuote(shop, newQuote(), user.id);
  const drafts = await openQuotes(shop, user.id);
  assert.equal(drafts[8].id, first.id);
  const panel = additionPanel(await quotePanel(shop, first.id, [user.id]));
  assert.equal(panel?.id, first.id);
  assert.equal(panel?.sections[0].title, "Cuisine");
  assert.deepEqual(Object.keys(panel!.sections[0].groups[0]).sort(), ["id", "name"]);
  assert.equal(await quotePanel(shop, first.id, []), null);
  assert.equal(await quotePanel("autre.local", first.id, user.id), null);
  await db.quote.update({ where: { id: first.id }, data: { status: "archived" } });
  assert.equal(await quotePanel(shop, first.id, user.id), null);
});
