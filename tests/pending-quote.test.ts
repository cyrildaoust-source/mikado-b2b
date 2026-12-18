import assert from "node:assert/strict";
import test from "node:test";
import { publicMeasure } from "../app/domain/manual-display";
import { pendingPrice } from "../app/domain/manual-fields";
import { areaPrice, manualPrice } from "../app/domain/manual-pricing";
import { dropOnQuote, reclassifyLine } from "../app/domain/move";
import { lockPrices } from "../app/domain/pro";
import {
  applyMikadoPolicy, emptyQuote, fiscalTotals, hasPendingQuote, localDraftSchema,
  makeLot, quoteLineSchema, quoteSchema, readState, setDeliveryFee, type Line,
} from "../app/domain/quote";
import { sheetRows } from "../app/domain/site-sheet";
import { draftInput } from "../app/services/shopify-api.server";

const product = {
  id: "p", name: "Cloisons", qty: 1, discount: 0, manualRef: "C-24",
  ...manualPrice("net", 100).patch,
};

function quote(patch: Partial<Line> = {}) {
  return quoteSchema.parse({
    ...emptyQuote(),
    shipping: { address1: "Rue du Marché 1", zip: "1000", city: "Bruxelles" },
    groups: [{ id: "g", section: "Travaux", sectionId: "s", selected: "p", items: [{ ...product, ...patch }] }],
  });
}

test("aucun montant, même 1 € ou 0 €, n'active l'attente de devis", () => {
  for (const price of [0, 100]) {
    const saved = readState(JSON.stringify(lockPrices(quote({ price }))));
    assert.ok(saved);
    assert.equal(hasPendingQuote(saved), false);
    assert.equal(saved.groups[0].items[0].priceConfirmed, true);
    assert.equal(fiscalTotals(saved).complete, true);
    assert.equal(fiscalTotals(saved).gross, price ? 121 : 0);
  }
});

test("le brouillon conserve le métrage et le coût privé, sans réutiliser l'ancien tarif", () => {
  const draft = quote({
    pendingQuote: true, manualGross: 121, costBreakdown: { subcontract: 3000 },
    areaPricing: { hundredths: 1250, unitCents: 500, unit: "m2", show: true },
  });
  assert.ok(localDraftSchema.safeParse({ ...draft, project: "" }).success);
  const saved = readState(JSON.stringify(lockPrices(applyMikadoPolicy(draft))));
  assert.ok(saved && hasPendingQuote(saved));
  const line = saved.groups[0].items[0];
  assert.equal(line.manualRef, "C-24");
  assert.equal(line.manualGross, undefined);
  assert.equal(line.price, 0);
  assert.equal(line.priceConfirmed, false);
  assert.deepEqual(line.areaPricing, { hundredths: 1250, unitCents: 0, unit: "m2", show: true });
  assert.equal(publicMeasure(line, "fr"), "12,5 m²");
  const [row] = sheetRows(saved, "interne", null);
  assert.equal(row.coutPro, 3000);
  assert.equal(row.prixClient, undefined);
  const { complete, net, tax, gross } = fiscalTotals(saved);
  assert.deepEqual([complete, net, tax, gross], [false, 0, 0, 0]);
  assert.throws(() => draftInput(saved, "D1", "test", true), /prix/);

  const price = areaPrice("gross", 400, line.areaPricing.hundredths, 21, { unit: "m2", show: true });
  assert.ok(price);
  Object.assign(line, { pendingQuote: undefined, ...price.patch });
  const priced = quoteSchema.parse(saved);
  assert.equal(hasPendingQuote(priced), false);
  assert.equal(fiscalTotals(priced).complete, true);
  assert.equal(fiscalTotals(priced).gross, 5000);
  assert.equal(priced.groups[0].items[0].unitCost, 3000);
  assert.equal(draftInput(priced, "D1", "test", true).lineItems.length, 1);
});

test("une ligne en attente n'augmente ni le total des autres lignes ni la livraison en pourcentage", () => {
  const draft = quote();
  const expected = fiscalTotals(setDeliveryFee(draft, true, "liv", 5));
  draft.groups.push({
    ...draft.groups[0], id: "g2", selected: "r",
    items: [quoteLineSchema.parse({ ...product, id: "r", name: "Radiateurs", ...pendingPrice() })],
  });
  const mixed = setDeliveryFee(draft, true, "liv", 5);
  assert.deepEqual(fiscalTotals(mixed), { ...expected, complete: false });
  assert.throws(() => draftInput(mixed, "D1", "test", true), /prix/);
  assert.equal(reclassifyLine(draft, "r", "g", "option"), draft);
  assert.equal(reclassifyLine(draft, "p", "g2", "variant"), draft);
  const source = { kind: "group", groupId: "g2" } as const;
  assert.equal(dropOnQuote(draft, source, { kind: "group", groupId: "g" }), draft);
  const moved = dropOnQuote(draft, source, { kind: "section", sectionId: "s2", title: "Salon" });
  assert.ok(moved.groups.find((g) => g.sectionId === "s2")?.items[0].pendingQuote);
});

test("l'attente est réservée au produit manuel seul, sans option, variante, lot ni prix source", () => {
  const waiting = { ...product, ...pendingPrice() };
  const other = { ...product, id: "other" };
  for (const invalid of [
    { sourcePrice: 100 }, { variantId: "gid://shopify/ProductVariant/123" }, { deliveryFee: true },
    { chargePercent: 5 }, { parts: [other] },
  ]) assert.equal(quoteLineSchema.safeParse({ ...waiting, ...invalid }).success, false);
  assert.equal(quoteLineSchema.safeParse({ ...other, parts: [waiting] }).success, false);
  const s = quote(pendingPrice());
  assert.equal(makeLot(s, "p", "lot"), s);
  const group = { ...s.groups[0], items: [other, waiting], selected: other.id };
  assert.equal(quoteSchema.safeParse({ ...s, groups: [group] }).success, false);
  assert.equal(quoteSchema.safeParse({ ...s, extras: [{ ...other, selected: false, parent: "g" }] }).success, false);
  assert.equal(quoteSchema.safeParse({ ...quote(), extras: [{ ...other, ...pendingPrice(), selected: true }] }).success, false);
});
