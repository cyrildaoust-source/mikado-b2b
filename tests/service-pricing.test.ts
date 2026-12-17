import assert from "node:assert/strict";
import test from "node:test";
import { clientQuote, fromClientQuote } from "../app/domain/client-quote";
import { isCataloguePrice, lockPrices, proBilling } from "../app/domain/pro";
import {
  emptyQuote,
  fiscalTotals,
  grossUnit,
  lineSchema,
  lineTax,
  lineTotal,
  LINE_PRICE_MAX,
  mikadoTotals,
  readState,
  setChargeMode,
} from "../app/domain/quote";
import { offerChanged } from "../app/domain/offer-drift";
import { manualPrice, manualPriceMax, manualUnitGross } from "../app/domain/manual-pricing";
import { draftInput } from "../app/services/shopify-api.server";

const service = (price: ReturnType<typeof manualPrice>) => ({
  ...lineSchema.parse({
    id: "s",
    name: "Montage",
    qty: 1,
    discount: 0,
    requiresShipping: false,
    ...price.patch,
  }),
  selected: true,
});

test("la prestation convertit le prix unitaire HTVA ou TVAc au taux du devis", () => {
  assert.equal(manualPrice("net", 10000).gross, 12100);
  assert.equal(manualPrice("gross", 12100).net, 10000);
  assert.equal(manualPrice("net", 50).gross, 61);
  assert.equal(manualPrice("net", 10000, 6).gross, 10600);
  assert.equal(manualPrice("gross", 10600, 6).net, 10000);
  assert.equal(manualPrice("gross", 10000, 0).net, 10000);
  const line = service(manualPrice("net", 10000));
  assert.equal(manualUnitGross({ ...line, taxable: false }), 10000);
  assert.equal(manualUnitGross({ ...line, vatRate: null }), 10000);
});

test("le TVAc exact survit à la sauvegarde et au partage, sans achat facturé par Mikado", () => {
  const line = service(manualPrice("gross", 3));
  assert.equal(line.price, 2);
  const saved = readState(JSON.stringify(lockPrices({ ...emptyQuote(), extras: [line] })));
  assert.ok(saved);
  assert.equal(manualUnitGross(saved.extras[0]), 3);
  assert.equal(fiscalTotals(saved).gross, 3);
  assert.equal(fiscalTotals(fromClientQuote(clientQuote(saved))).gross, 3);
  assert.equal(isCataloguePrice(saved.extras[0]), false);
  assert.equal(proBilling(saved, 10).gross, 0);
});

test("l’envoi à Shopify garde le montant unitaire exact et le statut de prestation", () => {
  const state = emptyQuote();
  state.shipping.address1 = "Avenue Brugmann 12";
  state.shipping.city = "Bruxelles";
  state.shipping.zip = "1000";
  state.extras = [service(manualPrice("gross", 3))];
  const [line] = draftInput(state, "D-1", "test", true).lineItems;
  assert.ok("originalUnitPriceWithCurrency" in line);
  assert.equal(line.originalUnitPriceWithCurrency.amount, "0.03");
  assert.equal(line.requiresShipping, false);
});

test("un aller-retour en pourcentage conserve le TVAc fixe, y compris après sauvegarde", () => {
  // 5 % de 0,40 € donnent le même HTVA que la prestation. Son TVAc ne doit pas s’appliquer.
  const product = lineSchema.parse({ id: "p", name: "Vis", price: 40, qty: 1, discount: 0, vatRate: 21 });
  const state = emptyQuote();
  state.groups = [{ id: "g", section: "", sectionId: "", selected: "p", syncQty: true, items: [product] }];
  const fixed = { ...service(manualPrice("gross", 3)), qty: 2, discount: 10, unitCost: 1 };
  state.extras = [fixed];
  const percentage = setChargeMode(state, "s", "percent");
  const saved = readState(JSON.stringify(lockPrices(percentage)));
  assert.ok(saved);
  assert.equal(saved.extras[0].price, 2);
  assert.equal(grossUnit(saved.extras[0]), null);
  assert.equal(manualUnitGross(saved.extras[0]), 2);
  const [restored] = setChargeMode(saved, "s", "fixed").extras;
  assert.deepEqual(restored, fixed);
  assert.equal(manualUnitGross(restored), 3);
});

test("modifier le HTVA efface la source TVAc, même à HTVA identique", () => {
  const line = service(manualPrice("gross", 3));
  const changed = { ...line, ...manualPrice("net", 2).patch };
  assert.equal(grossUnit(changed), null);
  assert.equal(manualUnitGross(changed), 2);
  assert.equal(lineTotal(changed) + lineTax(changed), 2);
});

test("le TVAc manuel vaut aussi pour une option libre et reste sans effet sur le catalogue", () => {
  const line = service(manualPrice("gross", 3));
  const option = { ...line, parent: "g" };
  assert.equal(grossUnit(option), 3);
  assert.equal(grossUnit({ ...line, deliveryFee: true }), null);
  assert.equal(grossUnit({ ...line, variantId: "gid://shopify/ProductVariant/1" }), null);
  assert.equal(grossUnit({ ...line, price: 4 }), null);
  assert.equal(grossUnit({ ...line, chargePercent: 5 }), null);
});

test("un centime de TVAc change l’offre, une modification du coût interne la laisse intacte", () => {
  const net = service(manualPrice("net", 10002));
  const gross = service(manualPrice("gross", 12103));
  const sent = { ...emptyQuote(), extras: [net] };
  assert.equal(offerChanged(sent, { ...sent, extras: [gross] }), true);
  assert.equal(offerChanged(sent, { ...sent, extras: [{ ...net, unitCost: 5000 }] }), false);
});

test("la remise et la TVA s’arrondissent sur la ligne dans le mode saisi", () => {
  const gross = { ...service(manualPrice("gross", 5000)), qty: 2 };
  const net = { ...service(manualPrice("net", 4132)), qty: 2 };
  assert.equal(lineTotal(gross) + lineTax(gross), 10000);
  assert.equal(lineTotal(net) + lineTax(net), 9999);
  const discounted = { ...gross, discount: 10 };
  assert.equal(manualUnitGross(discounted), 5000);
  assert.equal(lineTotal(discounted) + lineTax(discounted), 9000);
});

test("en franchise, le client paie le TVAc saisi sans ventilation de TVA", () => {
  const state = { ...emptyQuote(), vatFranchise: true, extras: [service(manualPrice("gross", 3))] };
  assert.equal(fiscalTotals(state).net, 3);
  assert.equal(fiscalTotals(state).tax, 0);
  assert.equal(mikadoTotals(state).net, 2);
  assert.equal(mikadoTotals(state).tax, 1);
});

test("les deux plafonds correspondent au prix HTVA maximal d’une ligne", () => {
  assert.equal(manualPriceMax("net"), LINE_PRICE_MAX);
  assert.equal(manualPriceMax("gross"), 121000000);

  for (const field of ["net", "gross"] as const) {
    assert.equal(service(manualPrice(field, 0)).price, 0);
    const max = manualPriceMax(field);
    assert.equal(service(manualPrice(field, max)).price, LINE_PRICE_MAX);
    assert.throws(() => service(manualPrice(field, max + 1)));
  }
});
