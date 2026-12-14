import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, type QuoteState } from "../../app/domain/quote";
import { archiveQuote, createQuote, restoreTrashedQuote, trashQuote, unarchiveQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { directOrderPreview, invoiceQueue, markInvoiced, markPaid, orderDirect } from "../../app/services/decision.server";

// Audit, constat 71 : commander, facturer, payer, archiver, restaurer,
// rejouer. Une seule décision, une seule facture, statut payé conservé.
const shop = `archive-${Date.now()}.local`;

function state(): QuoteState {
  const s = emptyQuote();
  s.client = "Client fictif";
  s.groups = [{ id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
    items: [lineSchema.parse({ id: "a", name: "a", qty: 1, price: 100000, discount: 0, vatRate: 21, sourcePrice: 100000 })] }];
  return s;
}

test("devis payé : archiver puis restaurer ne rouvre pas le brouillon", async () => {
  const u = await db.user.create({ data: { email: `a-${Date.now()}@test.be`, name: "Archi", role: "architect" } });
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const q = await createQuote(shop, state(), u.id);
  await publishQuote(shop, q.id, 1, null);
  await db.revision.update({ where: { quoteId_version: { quoteId: q.id, version: 1 } }, data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") } });
  const me = { id: u.id, role: "architect", name: "Archi" };
  // Devis sans adresse : elle se donne en commandant (Cyril, 13/12/2026).
  const order = {
    firstName: "A",
    lastName: "T",
    terms: "on",
    firm: "on",
    shipAddress1: "Avenue Brugmann 12",
    shipZip: "1180",
    shipCity: "Uccle",
    shipCountry: "BE",
    shipPhone: "0470 12 34 56",
  };
  const seal = (await directOrderPreview(shop, q.id, 1, u.id))!.seal;
  const d = await orderDirect(shop, q.id, 1, me, { ...order, seal });
  await markInvoiced(shop, d.id, null, "2027-01-31", 0);
  await markPaid(shop, d.id, null, new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Brussels" }));

  const v = (await db.quote.findUniqueOrThrow({ where: { id: q.id } })).version;
  await archiveQuote(shop, q.id, v);
  await unarchiveQuote(shop, q.id, v);
  assert.equal((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "accepted");
  // Rejouer la commande : refusée.
  assert.equal(await directOrderPreview(shop, q.id, 1, u.id), null);
  await assert.rejects(() => orderDirect(shop, q.id, 1, me, { ...order, seal }));
  // Corbeille puis restauration : même règle.
  await archiveQuote(shop, q.id, v);
  await trashQuote(shop, q.id, v).catch(() => null);
  const st = (await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status;
  if (st === "deleted") await restoreTrashedQuote(shop, q.id, v);
  assert.notEqual((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status, "draft");

  const decisions = await db.quoteDecision.findMany({ where: { quoteId: q.id } });
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].status, "invoiced");
  assert.ok(decisions[0].paidAt);
  assert.equal((await invoiceQueue(shop)).filter((r) => r.quoteId === q.id && r.status === "signed").length, 0);
});

test("la base refuse une seconde décision active sur la même révision", async () => {
  const u = await db.user.create({ data: { email: `b-${Date.now()}@test.be`, name: "Archi", role: "architect" } });
  const q = await createQuote(shop, state(), u.id);
  const r = await db.revision.findFirstOrThrow({ where: { quoteId: q.id } });
  const data = { quoteId: q.id, revisionId: r.id, choices: "{}", clientFirstName: "A", clientLastName: "B", net: 1, tax: 0, gross: 1, deadline: new Date() };
  await db.quoteDecision.create({ data });
  await assert.rejects(() => db.quoteDecision.create({ data }));
  await db.quoteDecision.updateMany({ where: { quoteId: q.id }, data: { status: "reopened" } });
  await db.quoteDecision.create({ data });
});
