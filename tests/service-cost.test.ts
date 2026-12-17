import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteDocument } from "../app/components/QuoteDocument";
import { clientQuote } from "../app/domain/client-quote";
import { projectMargin } from "../app/domain/margin";
import { lockPrices, proBilling } from "../app/domain/pro";
import {
  emptyQuote, fiscalTotals, LINE_PRICE_MAX, lineSchema, localDraftSchema,
  quoteSchema, readState, setChargeMode, type QuoteState,
} from "../app/domain/quote";
import { draftInput } from "../app/services/shopify-api.server";

const service = {
  id: "pose", name: "Pose de rideaux", qty: 2, price: 18000, discount: 10,
  vatRate: 21, requiresShipping: false, selected: true,
};

function quote(unitCost?: number) {
  return quoteSchema.parse({
    ...emptyQuote(),
    shipping: { address1: "Avenue Brugmann 12", zip: "1180", city: "Uccle" },
    extras: [{ ...service, unitCost }],
  });
}

test("coût de prestation : centimes entiers, zéro distinct d'un coût inconnu", () => {
  assert.equal(quote().extras[0].unitCost, undefined);
  assert.equal(quote(0).extras[0].unitCost, 0);
  assert.equal(quote(LINE_PRICE_MAX).extras[0].unitCost, LINE_PRICE_MAX);

  for (const invalid of [-1, 0.1, LINE_PRICE_MAX + 1]) assert.throws(() => quote(invalid));
  assert.ok(!("unitCost" in lineSchema.parse({ ...service, unitCost: 12345 })));
});

test("coût de prestation : conservé dans le brouillon, le devis et après un changement de mode", () => {
  const draft = localDraftSchema.parse({ ...quote(12345), project: "" });
  const percent = setChargeMode(draft, service.id, "percent");
  const fixed = setChargeMode(percent, service.id, "fixed");
  const saved = readState(JSON.stringify(lockPrices({ ...fixed, project: "Maison" })));
  assert.equal(saved?.extras[0].unitCost, 12345);
  assert.equal(saved?.extras[0].qty, 2);
});

test("coût de prestation : sans effet sur le client, le PDF, la commande ni la facturation Mikado", () => {
  const priced = quote(12345);
  const unknown = quote();

  const render = (state: QuoteState) => renderToStaticMarkup(
    createElement(QuoteDocument, { state, number: "D1", version: 1, issuedAt: new Date(0) }),
  );

  assert.deepEqual(clientQuote(priced), clientQuote(unknown));
  assert.equal(render(priced), render(unknown));
  assert.deepEqual(draftInput(priced, "D1", "test"), draftInput(unknown, "D1", "test"));
  assert.deepEqual(fiscalTotals(priced), fiscalTotals(unknown));
  assert.deepEqual(proBilling(priced, 10), proBilling(unknown, 10));
  assert.deepEqual(projectMargin(priced, 10), projectMargin(unknown, 10));
});
