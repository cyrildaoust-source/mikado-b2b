import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteDocument } from "../app/components/QuoteDocument";
import { clientQuote, fromClientQuote } from "../app/domain/client-quote";
import { manualPrice } from "../app/domain/manual-pricing";
import { offerChanged } from "../app/domain/offer-drift";
import { lockPrices, proBilling } from "../app/domain/pro";
import {
  emptyQuote, fiscalTotals, grossUnit, makeLot, quoteSchema, readState, setChargeMode, type QuoteState,
} from "../app/domain/quote";
import { sheetRows } from "../app/domain/site-sheet";
import { draftInput } from "../app/services/shopify-api.server";

function quote(unitCost?: number) {
  const product = {
    id: "p", name: "Table en chêne", qty: 2, discount: 0, requiresShipping: false,
    ...manualPrice("gross", 12103).patch, unitCost,
  };
  return quoteSchema.parse({
    ...emptyQuote(),
    shipping: { address1: "Avenue Brugmann 12", zip: "1180", city: "Uccle" },
    groups: [{ id: "g", section: "Salon", sectionId: "s", selected: "p", items: [product] }],
    extras: [{ ...product, id: "o", name: "Rallonge", parent: "g", selected: true, qty: 1 }],
  });
}

test("une ligne personnalisée et son option gardent le TVAc exact et leur coût privé", () => {
  const saved = readState(JSON.stringify(lockPrices(quote(6789))));
  assert.ok(saved);
  assert.equal(grossUnit(saved.groups[0].items[0]), 12103);
  assert.equal(grossUnit(saved.extras[0]), 12103);
  assert.equal(fiscalTotals(saved).gross, 36309);
  assert.equal(fiscalTotals(fromClientQuote(clientQuote(saved))).gross, 36309);
  assert.equal(proBilling(saved, 10).gross, 0);
  assert.deepEqual(sheetRows(saved, "interne", null).map((r) => r.coutPro), [13578, 6789]);
  assert.deepEqual(sheetRows(saved, "chantier", null), sheetRows(quote(), "chantier", null));
  assert.equal(offerChanged(saved, quote()), false);
  const changed = quote();
  Object.assign(changed.groups[0].items[0], manualPrice("net", 10002).patch);
  assert.equal(offerChanged(saved, changed), true);
});

test("le coût des lignes libres ne figure ni dans le partage, ni dans le PDF, ni dans Shopify", () => {
  const priced = quote(6789);
  const unknown = quote();
  const render = (state: QuoteState) => renderToStaticMarkup(
    createElement(QuoteDocument, { state, number: "D1", version: 1, issuedAt: new Date(0) }),
  );
  assert.deepEqual(clientQuote(priced), clientQuote(unknown));
  assert.equal(render(priced), render(unknown));
  const order = draftInput(priced, "D1", "test", true);
  assert.deepEqual(order, draftInput(unknown, "D1", "test", true));
  for (const line of order.lineItems) {
    assert.ok("originalUnitPriceWithCurrency" in line);
    assert.equal(line.originalUnitPriceWithCurrency.amount, "121.03");
  }
});

test("transformer un produit libre en lot conserve le coût et le TVAc sur le composant seul", () => {
  const saved = readState(JSON.stringify(makeLot(quote(6789), "p", "lot")));
  assert.ok(saved);
  const lot = saved.groups[0].items[0];
  assert.equal(lot.unitCost, undefined);
  assert.equal(lot.manualGross, undefined);
  assert.equal(lot.parts?.[0].unitCost, 6789);
  assert.equal(fiscalTotals(saved).gross, 36309);
  assert.equal(sheetRows(saved, "interne", null)[0].coutPro, 13578);
  assert.equal(JSON.stringify(clientQuote(saved)).includes("unitCost"), false);
});

test("les anciennes prestations gardent leur TVAc même après un passage en pourcentage", () => {
  const state = quote();
  delete state.extras[0].parent;
  const legacy = (s: QuoteState) => readState(JSON.stringify(s).replaceAll('"manualGross":', '"serviceGross":'));
  const fixed = legacy(state);
  const percentage = legacy(setChargeMode(state, "o", "percent"));
  assert.ok(fixed && percentage);
  assert.equal(grossUnit(fixed.extras[0]), 12103);
  assert.equal(grossUnit(setChargeMode(percentage, "o", "fixed").extras[0]), 12103);
});
