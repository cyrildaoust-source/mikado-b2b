import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema } from "../../app/domain/quote";
import { siteSheet } from "../../app/services/site-sheet.server";

// Constat 50 : le bordereau suit l'accord du client, pas le brouillon d'après.
const shop = `sheet-${Date.now()}.local`;
const line = (id: string, name: string) =>
  lineSchema.parse({ id, name, qty: 1, price: 100000, discount: 0, vatRate: 21, sku: `SKU-${id}`, sourcePrice: 121000, sourceIncludesTax: true, sourceVatRate: 21 });

function state(selected: string) {
  return JSON.stringify({
    ...emptyQuote(),
    project: "Projet bordereau",
    groups: [{ id: "g", section: "Séjour", sectionId: "s", selected, syncQty: true, items: [line("a", "Canapé - Lin"), line("b", "Canapé - Velours")] }],
  });
}

test("bordereau : choix du client après accord, brouillon sinon", async () => {
  const q = await db.quote.create({
    data: { shop, number: "MD-T-SHEET", title: "Projet", customer: "", state: state("a") },
  });
  let { csv, name } = await siteSheet(shop, q.id, "chantier");
  assert.equal(name, "MD-T-SHEET-bordereau-chantier.csv");
  assert.ok(csv.includes("Non accepté"));
  assert.ok(csv.includes(";Lin;"));

  const rev = await db.revision.create({ data: { quoteId: q.id, version: 1, publishedNumber: 1, state: state("a") } });
  await db.quoteDecision.create({
    data: {
      quoteId: q.id, revisionId: rev.id, status: "accepted", choices: JSON.stringify({ groups: { g: "b" } }),
      clientFirstName: "A", clientLastName: "B", net: 0, tax: 0, gross: 0, deadline: new Date(),
    },
  });
  // Le brouillon repart sur « Lin » : le bordereau garde le choix accepté.
  await db.quote.update({ where: { id: q.id }, data: { state: state("a") } });
  ({ csv } = await siteSheet(shop, q.id, "chantier"));
  assert.ok(csv.includes("Accepté par le client le"));
  assert.ok(csv.includes("révision R1"));
  assert.ok(csv.includes(";Velours;"));
  assert.ok(!csv.includes(";Lin;"));
});
