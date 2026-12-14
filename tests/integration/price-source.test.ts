import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { emptyQuote, lineSchema, setDeliveryFee, type QuoteState } from "../../app/domain/quote";
import { lockPrices, proBilling } from "../../app/domain/pro";
import { createQuote } from "../../app/services/quotes.server";
import { publishQuote } from "../../app/services/conversion.server";
import { demoProducts } from "../../app/services/catalog.server";
import { PriceUnverified, verifyCataloguePrices } from "../../app/services/price-source.server";
import { orderDirect } from "../../app/services/decision.server";
import { saveFirm } from "../../app/services/firm.server";
import type { Line } from "../../app/domain/quote";

// Audit, constat 66 : même variante, prix source annoncé juste, à 1 € ou
// absent. Le serveur retrouve le prix du catalogue ou refuse.
const shop = `price-${Date.now()}.local`;
const v = demoProducts[0].productVariants[0];

function state(source: number | null, extra: Partial<Line> = {}): QuoteState {
  const s = emptyQuote();
  s.client = "Client fictif";
  s.groups = [
    {
      id: "g", section: "Salon", sectionId: "s", selected: "a", syncQty: true,
      items: [lineSchema.parse({ id: "a", name: "Chaise", sku: v.sku, qty: 2, price: source ?? 0, discount: 10, vatRate: 21, sourcePrice: source, variantId: null, ...extra })],
    },
  ];
  // Ligne manuelle légitime : son prix est gardé, Mikado ne la facture pas.
  s.extras = [{ ...lineSchema.parse({ id: "pose", name: "Pose", qty: 1, price: 15000, discount: 0, vatRate: 21 }), selected: true, parent: "g" }];
  return setDeliveryFee(s, true, "liv", 5);
}

for (const [label, source] of [["juste", v.price], ["1 €", 100], ["absent", null]] as const) {
  test(`prix source ${label} : le serveur reprend ${v.price / 100} € du catalogue`, async () => {
    const fixed = lockPrices(await verifyCataloguePrices(null, state(source)));
    const line = fixed.groups[0].items[0];
    assert.equal(line.sourcePrice, v.price);
    assert.equal(line.price, v.price);
    assert.equal(fixed.extras.find((e) => e.id === "pose")!.price, 15000, "ligne manuelle gardée");
    // 10 % de remise de classe : marchandise pro = 2 × prix public − 10 %.
    // SAFETY: fixture partielle : le test n'exerce que ces champs.
    const b = proBilling(fixed as never, 10);
    assert.equal(b.merchandisePro, Math.round(v.price * 2 * 0.9));
  });
}

test("variante inconnue : publication refusée, rien de figé", async () => {
  const u = await db.user.create({ data: { email: `p-${Date.now()}@test.be`, name: "Archi", role: "architect" } });
  const q = await createQuote(shop, state(100, { variantId: "gid://shopify/ProductVariant/1" }), u.id);
  await assert.rejects(() => publishQuote(shop, q.id, 1, null), PriceUnverified);
  const r = await db.revision.findFirstOrThrow({ where: { quoteId: q.id } });
  assert.equal(r.publishedNumber, null);
});

test("prix falsifié dans un devis enregistré : publication refusée tant qu'il n'est pas repris", async () => {
  const u = await db.user.create({ data: { email: `p2-${Date.now()}@test.be`, name: "Archi", role: "architect" } });
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const q = await createQuote(shop, state(100), u.id);
  await assert.rejects(() => publishQuote(shop, q.id, 1, null), /diffère/);
  const q2 = await createQuote(shop, lockPrices(await verifyCataloguePrices(null, state(100))), u.id);
  await publishQuote(shop, q2.id, 1, null);
  const r = await db.revision.findFirstOrThrow({ where: { quoteId: q2.id } });
  assert.ok(r.publishedNumber && r.pricesVerifiedAt);
});

test("version figée avant la vérification : commande refusée si le prix ne suit plus le catalogue", async () => {
  const u = await db.user.create({ data: { email: `p3-${Date.now()}@test.be`, name: "Archi", role: "architect" } });
  await saveFirm(u.id, { name: "Atelier", legalForm: "PP", address: "Rue 1", vat: "BE1", phone: "", email: "", website: "", iban: "BE68539007547034" });
  const q = await createQuote(shop, state(100), u.id);
  // Simule une ancienne version figée avec un prix source à 1 €.
  const max = await db.revision.aggregate({ _max: { publishedNumber: true } });
  await db.revision.update({
    where: { quoteId_version: { quoteId: q.id, version: 1 } },
    data: { publishedNumber: (max._max.publishedNumber ?? 0) + 1, issuedAt: new Date(), pdfGeneratedAt: new Date(), pdf: Buffer.from("pdf") },
  });
  const order = { firstName: "Archi", lastName: "Test", terms: "on", firm: "on" };
  await assert.rejects(
    () => orderDirect(shop, q.id, 1, { id: u.id, role: "architect", name: "Archi" }, order),
    /ne correspondent plus au catalogue/,
  );
  assert.equal(await db.quoteDecision.count({ where: { quoteId: q.id } }), 0);
});

test("lot et option du catalogue : chaque produit retrouve son prix", async () => {
  const w = demoProducts[1].productVariants[0];
  const s = state(v.price);
  s.groups[0].items[0] = lineSchema.parse({
    id: "a", name: "Lot", qty: 1, price: 1, discount: 0, vatRate: 21, sourcePrice: null,
    parts: [
      lineSchema.parse({ id: "p1", name: "A", sku: v.sku, qty: 2, price: 1, discount: 0, vatRate: 21, sourcePrice: 1 }),
      lineSchema.parse({ id: "p2", name: "B", sku: w.sku, qty: 1, price: 1, discount: 0, vatRate: 21, sourcePrice: null }),
    ],
  });
  s.extras.push({ ...lineSchema.parse({ id: "opt", name: "Option", sku: w.sku, qty: 1, price: 1, discount: 0, vatRate: 21, sourcePrice: 1 }), selected: true, parent: "g" });
  const fixed = lockPrices(await verifyCataloguePrices(null, s));
  const lot = fixed.groups[0].items[0];
  assert.deepEqual(lot.parts!.map((p) => p.sourcePrice), [v.price, w.price]);
  assert.equal(lot.price, v.price * 2 + w.price);
  assert.equal(fixed.extras.find((e) => e.id === "opt")!.price, w.price);
});
