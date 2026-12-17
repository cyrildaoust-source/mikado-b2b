import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema } from "../../app/domain/quote";
import { DAY } from "../../app/domain/trend";
import { statistics } from "../../app/services/statistics.server";

test("statistiques : distinguer proposition, accord et vente, respecter les choix figés et exclure l'équipe des visites", async () => {
  const shop = "statistics-" + Date.now() + ".local";
  const architect = await db.user.create({ data: { name: "Anna", email: "studio@" + shop } });
  const staff = await db.user.create({ data: { name: "Boutique", email: "shop@" + shop, house: true } });
  const now = new Date(Date.now() + 1000);
  const old = new Date(now.getTime() - 9 * DAY);
  const line = (id: string, qty = 1) => lineSchema.parse({
    id, sku: id, name: id, vendor: "Maison", qty, price: 10000, discount: 0, vatRate: 21,
  });
  const state = JSON.stringify({
    ...emptyQuote(),
    groups: [
      { id: "salon", syncQty: false, selected: "A", section: "Salon", items: [line("A"), line("B", 2)] },
      { id: "bureau", selected: "C", section: "Bureau", items: [{ ...line("C"), sku: "B" }] },
    ],
    extras: [
      { ...line("D"), parent: "salon", selected: false },
      { ...line("pose"), selected: true },
    ],
  });
  const quote = await db.quote.create({ data: {
    shop, ownerId: architect.id, title: "Test", customer: "Test", state,
    revisions: { create: { version: 1, state } },
  }, include: { revisions: true } });
  const decision = await db.quoteDecision.create({ data: {
    quoteId: quote.id, revisionId: quote.revisions[0].id, clientFirstName: "A", clientLastName: "B",
    acceptedAt: old, deadline: now, net: 50000, tax: 10500, gross: 60500,
    choices: JSON.stringify({ groups: { salon: "B" }, options: { D: true } }),
    billing: JSON.stringify({ kind: "architect", net: 40000 }),
  } });
  await db.proVisit.createMany({ data: [architect, staff].map((u) => ({
    userId: u.id, startedAt: old, lastSeenAt: new Date(now.getTime() - 7 * DAY + 60000),
  })) });
  const data = await statistics(shop, 7, now);
  assert.equal(data.totals.orders, 0);
  assert.equal(data.totals.quotes, 1);
  assert.equal(data.products.find((r) => r.name === "B")?.quotes, 1);
  assert.equal(data.architects.find((p) => p.id === String(architect.id))?.time, 60000);
  assert(!data.architects.some((p) => p.id === String(staff.id)));
  await db.quote.update({ where: { id: quote.id }, data: { state: JSON.stringify(emptyQuote()) } });
  const change = async (status: string) => {
    await db.quoteDecision.update({ where: { id: decision.id }, data: { status, architectSignedAt: now } });
    return statistics(shop, 7, now);
  };
  const signed = await change("signed");
  assert.equal(signed.totals.net, 40000);
  assert.equal(signed.totals.units, 4);
  assert.equal(signed.brands[0].orders, 1);
  assert.deepEqual(signed.products.map((r) => [r.name, r.units]), [["B", 3], ["D", 1]]);
  assert.equal((await change("invoiced")).totals.invoiced, 1);
  assert.equal((await statistics("other-" + shop, 7, now)).totals.orders, 0);
  assert.equal((await change("cancelled")).totals.orders, 0);
});
