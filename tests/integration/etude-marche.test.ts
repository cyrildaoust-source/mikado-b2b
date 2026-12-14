import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, type QuoteState } from "../../app/domain/quote";
import { archiveQuote, createQuote, unarchiveQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { saveFirm } from "../../app/services/firm.server";
import { directOrderPreview, orderDirect } from "../../app/services/decision.server";
import { activityOverview } from "../../app/services/activity.server";
import { brandDemandView, requestBrand } from "../../app/services/brand-demand.server";
import {
  IssueRefused,
  openIssues,
  quoteIssues,
  reportIssue,
  updateIssue,
} from "../../app/services/delivery-issues.server";

// Étude de marché prescripteurs (14/12/2026) : devis perdu et son motif,
// marques demandées, problème à la livraison.
const shop = `etude-${Date.now()}.local`;

function state(vendor = "HAY", variant = true): QuoteState {
  const s = emptyQuote();
  s.client = "Client fictif";
  s.groups = [
    {
      id: "g",
      section: "Salon",
      sectionId: "s",
      selected: "a",
      syncQty: true,
      items: [
        lineSchema.parse({
          id: "a",
          name: "Chaise",
          qty: 1,
          price: 100000,
          discount: 0,
          vatRate: 21,
          sourcePrice: 100000,
          vendor,
          variantId: variant ? "gid://shopify/ProductVariant/1" : null,
        }),
      ],
    },
  ];
  return s;
}

async function architect(tag: string) {
  const u = await db.user.create({
    data: { email: `${tag}-${Date.now()}@test.be`, name: `Archi ${tag}`, role: "architect" },
  });
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  return u;
}

async function ordered(u: { id: number }, s: QuoteState) {
  const q = await createQuote(shop, s, u.id);
  await publishQuote(shop, q.id, 1, null);
  await db.revision.update({
    where: { quoteId_version: { quoteId: q.id, version: 1 } },
    data: { pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") },
  });
  const seal = (await directOrderPreview(shop, q.id, 1, u.id))!.seal;
  await orderDirect(shop, q.id, 1, { id: u.id, role: "architect", name: "Archi" }, {
    firstName: "A",
    lastName: "T",
    terms: "on",
    firm: "on",
    shipAddress1: "Avenue Brugmann 12",
    shipZip: "1180",
    shipCity: "Uccle",
    shipCountry: "BE",
    shipPhone: "0470 12 34 56",
    seal,
  });
  return q;
}

test("devis perdu : motif à l'archivage, effacé à la restauration, compté dans Activité", async () => {
  const u = await architect("perdu");
  const q = await createQuote(shop, state(), u.id);
  await archiveQuote(shop, q.id, 1, { reason: "billing", note: "franchise de TVA" });
  let row = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
  assert.equal(row.status, "archived");
  assert.equal(row.lostReason, "billing");
  assert.equal(row.lostNote, "franchise de TVA");
  assert.ok(row.lostAt);
  const overview = await activityOverview(shop);
  assert.equal(overview.losses.all.reasons.find((r) => r.key === "billing")!.count >= 1, true);
  assert.ok(overview.losses.latest.some((l) => l.id === q.id && l.note === "franchise de TVA"));
  await unarchiveQuote(shop, q.id, 1);
  row = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
  assert.equal(row.status, "draft");
  assert.equal(row.lostReason, null);
  assert.equal(row.lostNote, "");
});

test("devis perdu : un devis commandé s'archive sans motif ; parcours jusqu'à la commande", async () => {
  const u = await architect("commande");
  const q = await ordered(u, state("HAY", false));
  const v = (await db.quote.findUniqueOrThrow({ where: { id: q.id } })).version;
  await archiveQuote(shop, q.id, v, { reason: "price", note: "x" });
  const row = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
  assert.equal(row.lostReason, null);
  await unarchiveQuote(shop, q.id, v);
  await db.brandOrder.create({ data: { quoteId: q.id, vendor: "HAY", orderedAt: new Date() } });
  const me = (await activityOverview(shop)).rows.find((r) => r.id === u.id)!;
  const step = (k: string) => me.steps.find((s) => s.key === k)!.at;
  assert.ok(step("signed"));
  assert.ok(step("ordered"));
  assert.equal(step("delivered"), null);
});

test("marques demandées : demande, ligne libre et commande comptées une fois par projet", async () => {
  const u = await architect("marque");
  const first = await requestBrand(shop, u.id, " Bolia ", "canapé Cosima");
  assert.equal(first.again, false);
  assert.equal((await requestBrand(shop, u.id, "bolia", "")).again, true);
  await assert.rejects(() => requestBrand(shop, u.id, "  ", ""));
  await ordered(u, state("Bolia", false));
  await createQuote(shop, state("HAY"), u.id);
  const rows = await brandDemandView(shop, ["HAY", "Muuto"]);
  const bolia = rows.find((r) => r.brand === "Bolia")!;
  assert.equal(bolia.inCatalogue, false);
  assert.equal(bolia.requested, 1);
  assert.equal(bolia.quotedOff, 1);
  assert.equal(bolia.ordered, 1);
  assert.deepEqual(bolia.notes, ["canapé Cosima"]);
  assert.equal(rows.find((r) => r.brand === "HAY")!.inCatalogue, true);
});

test("problème à la livraison : refusé avant la commande, suivi par Mikado Deco ensuite", async () => {
  const u = await architect("casse");
  const draft = await createQuote(shop, state(), u.id);
  const input = { kind: "broken" as const, product: "Chaise", description: "Pied fendu à la livraison" };
  await assert.rejects(() => reportIssue(shop, draft.id, u.id, input, null), IssueRefused);
  const q = await ordered(u, state("HAY", false));
  const photo = new File([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], "p.jpg", { type: "image/jpeg" });
  const id = await reportIssue(shop, q.id, u.id, input, photo);
  await assert.rejects(
    () => reportIssue(shop, q.id, u.id, input, new File([Buffer.from("texte")], "p.jpg")),
    IssueRefused,
  );
  let list = await quoteIssues(q.id);
  assert.equal(list.length, 1);
  assert.equal(list[0].hasPhoto, true);
  assert.equal(list[0].status, "open");
  assert.equal(list[0].author, u.name);
  assert.ok((await openIssues(shop)).some((i) => i.id === id));
  assert.equal(await updateIssue(shop, q.id, id, { status: "resolved", response: "Chaise remplacée" }), true);
  assert.equal(await updateIssue(shop, q.id, id, { status: "resolved", response: "Chaise remplacée" }), false);
  list = await quoteIssues(q.id);
  assert.equal(list[0].status, "resolved");
  assert.ok(list[0].resolvedAt);
  assert.ok(!(await openIssues(shop)).some((i) => i.id === id));
  await assert.rejects(() => updateIssue(shop, draft.id, id, { status: "open", response: "" }), IssueRefused);
  const mails = await db.mailOutbox.findMany({ where: { kind: { in: ["issue-mikado", "issue-architect"] } } });
  assert.ok(mails.some((m) => m.kind === "issue-mikado" && m.refId === id));
  assert.ok(mails.some((m) => m.kind === "issue-architect"));
});
