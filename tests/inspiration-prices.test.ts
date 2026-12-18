import assert from "node:assert/strict";
import test from "node:test";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InspirationDocument } from "../app/components/documents/InspirationDocument";
import { DOCUMENT_MODELS, type DocumentOptions } from "../app/domain/documents";
import { pendingPrice } from "../app/domain/manual-fields";
import { emptyQuote, quoteSchema, setDeliveryFee, type Line, type QuoteState } from "../app/domain/quote";

function project() {
  const chair = { id: "c", name: "Chaise", qty: 2, price: 10000, discount: 10, vatRate: 21 };
  const option = { id: "o", parent: "g", name: "Coussin", selected: true, qty: 1, price: 2000, discount: 0, vatRate: 21 };

  return setDeliveryFee(quoteSchema.parse({
    ...emptyQuote(),
    groups: [{ id: "g", section: "Salon", sectionId: "s1", selected: "c", items: [chair] }],
    extras: [
      option,
      { ...option, id: "x", name: "Plaid", selected: false },
      { id: "p", name: "Pose", selected: true, qty: 1, price: 3000, discount: 0, vatRate: 21 },
    ],
  }), true, "liv", 5);
}

function deck(state: QuoteState, prices: DocumentOptions["prices"]) {
  return load(renderToStaticMarkup(createElement(InspirationDocument, {
    state, options: { ...DOCUMENT_MODELS.inspiration.defaults, prices },
    boards: [{ room: "s1", src: "data:image/jpeg;base64,AA==" }], number: "D1", versionLabel: "R1",
  })));
}

test("inspiration TVAC : remise, option retenue, prestation et livraison incluses dans le budget", () => {
  const doc = deck({ ...project(), pdfPriceMode: "tvac" }, "lines");
  assert.doesNotMatch(doc("article").text(), /HTVA|Plaid/);
  assert.match(doc(".deck-product-foot strong").text(), /^242,00\s€ TVAC$/);
  assert.match(doc(".deck-room-budget").text(), /242,00\s€TVAC$/);
  assert.match(doc(".deck-budget-table").text(), /Salon.*242,00\s€ TVAC.*Pose.*36,30\s€ TVAC.*Livraison.*12,10\s€ TVAC/);
  assert.match(doc(".deck-budget-total").text(), /Total TVAC290,40\s€/);
  assert.match(doc(".deck-budget-total").text(), /Dont TVA50,40\s€/);
});

test("inspiration HTVA : le budget par pièce est net, le montant final à payer reste identique", () => {
  const doc = deck({ ...project(), pdfPriceMode: "htva" }, "rooms");
  assert.equal(doc(".deck-product-foot strong").length, 0);
  assert.match(doc(".deck-room-budget").text(), /200,00\s€HTVA$/);
  assert.match(doc(".deck-budget-table").text(), /Salon.*200,00\s€ HTVA.*Pose.*30,00\s€ HTVA.*Livraison.*10,00\s€ HTVA/);
  assert.match(doc(".deck-budget-total").text(), /Total HTVA240,00.*TVA50,40.*Total TVAC290,40/);
});

test("inspiration TVAC : le prix catalogue et le taux de l’option sont respectés séparément", () => {
  const state = project();

  const item = {
    ...state.groups[0].items[0], price: 4132, qty: 3, discount: 0,
    sourcePrice: 5000, sourceIncludesTax: true, sourceVatRate: 21, fromShopGrossPrice: true,
  };

  const doc = deck({
    ...state, taxPolicy: "historical", pdfPriceMode: "tvac",
    groups: [{ ...state.groups[0], items: [item] }],
    extras: [{ ...state.extras[0], vatRate: 6 }],
  }, "lines");

  assert.match(doc(".deck-product-foot strong").text(), /^171,20\s€ TVAC$/);
  assert.match(doc(".deck-budget-total").text(), /Total TVAC171,20\s€/);
});

test("inspiration : budget global ou sans prix, les planches restent présentes", () => {
  const state = { ...project(), pdfPriceMode: "tvac" as const };
  const total = deck(state, "total");
  assert.equal(total(".deck-board").length, 1);
  assert.doesNotMatch(total(".deck-room-head, .deck-products, .deck-budget-table").text(), /€/);
  assert.match(total(".deck-budget-total").text(), /Total TVAC290,40/);
  const none = deck(state, "none");
  assert.equal(none(".deck-board").length, 1);
  assert.doesNotMatch(none("article").text(), /€|HTVA|TVA|Budget/);
});

test("inspiration en franchise : les prix et les libellés restent ceux du devis commercial", () => {
  const doc = deck({ ...project(), vatFranchise: true, pdfPriceMode: "tvac" }, "lines");
  assert.doesNotMatch(doc("article").text(), /HTVA|TVAC|Dont TVA|21 %|Ajustement/);
  assert.match(doc(".deck-room-budget").text(), /242,00\s€/);
  assert.match(doc(".deck-budget-total").text(), /Total290,40\s€/);
  assert.match(doc(".deck-budget-total").text(), /TVA non applicable/);
});

test("inspiration : une TVA inconnue ne donne jamais un montant HTVA étiqueté TVAC", () => {
  const state = project();
  state.groups[0].items[0].vatRate = null;
  const doc = deck({ ...state, pdfPriceMode: "tvac" }, "lines");
  assert.match(doc(".deck-room-budget").text(), /À confirmer/);
  assert.match(doc(".deck-budget-total").text(), /À confirmer/);
  assert.doesNotMatch(doc(".deck-product-foot, .deck-room-budget, .deck-budget-table").text(), /€|TVAC|HTVA/);
  assert.doesNotMatch(doc(".deck-budget-total").text(), /€/);
});

function draftWithPendingPrices() {
  const state = project();
  const product = (id: string, section: string, patch: Partial<Line>) => ({
    id: "g-" + id, section, sectionId: section, selected: id,
    items: [{ id, name: id, qty: 1, discount: 0, vatRate: 21, ...patch }],
  });
  return setDeliveryFee(quoteSchema.parse({
    ...state,
    groups: [
      ...state.groups,
      product("Verrière", "Entrée", pendingPrice()),
      product("Échantillon", "Bureau", { price: 0 }),
      product("Tabouret", "Cuisine", { price: 5000, discount: 20 }),
      product("Plan de travail", "Cuisine", pendingPrice()),
    ],
  }), true, "liv", 5);
}

for (const mode of ["htva", "tvac"] as const) {
  test(`inspiration ${mode} : seuls les prix et les budgets complets sont chiffrés, y compris un vrai zéro`, () => {
    const state = { ...draftWithPendingPrices(), pdfPriceMode: mode };
    const [salon, stool, service, delivery] = mode === "tvac"
      ? ["242,00", "48,40", "36,30", "14,52"]
      : ["200,00", "40,00", "30,00", "12,00"];
    const priced = (n: string) => `${n} € ${mode.toUpperCase()}`;
    const pending = "À confirmer";
    for (const prices of ["lines", "rooms"] as const) {
      const doc = deck(state, prices);
      const texts = (selector: string) =>
        doc(selector).map((_, el) => doc(el).text().replace(/\s+/g, " ")).get();
      assert.deepEqual(texts(".deck-room-budget strong"), [salon + " €", pending, "0,00 €", pending]);
      assert.deepEqual(texts(".deck-room-budget small:not(:first-child)"), [mode.toUpperCase(), mode.toUpperCase()]);
      assert.deepEqual(texts(".deck-product-foot strong"), prices === "lines"
        ? [priced(salon), pending, priced("0,00"), priced(stool), pending] : []);
      assert.deepEqual(texts(".deck-budget-table td:last-child"), [
        priced(salon), pending, priced("0,00"), pending, priced(service), priced(delivery),
      ]);
      assert.doesNotMatch(doc(".deck-budget-total").text(), /€|Dont TVA/);
      assert.match(doc(".deck-budget-total").text(), /Total TVACÀ confirmer/);
      if (mode === "htva") assert.match(doc(".deck-budget-total").text(), /Total HTVAÀ confirmer/);
      else assert.doesNotMatch(doc("article").text(), /HTVA/);
    }
    const global = deck(state, "total");
    assert.match(global(".deck-budget-total").text(), /Total TVACÀ confirmer/);
    assert.doesNotMatch(global("article").text(), /€/);
    assert.doesNotMatch(deck(state, "none")("article").text(), /€|Budget|À confirmer/);
  });

  test(`inspiration ${mode} : un devis entièrement en attente n’est pas un devis gratuit`, () => {
    const waiting = draftWithPendingPrices().groups.filter((g) => g.items[0].pendingQuote);
    const state = quoteSchema.parse({ ...emptyQuote(), groups: waiting, pdfPriceMode: mode });
    const draft = deck(state, "lines");
    assert.doesNotMatch(draft("article").text(), /€/);
    assert.match(draft(".deck-budget-total").text(), /Total TVACÀ confirmer/);
    const free = deck({
      ...state,
      groups: waiting.map((g) => ({
        ...g,
        items: g.items.map((line) => ({ ...line, pendingQuote: undefined, priceConfirmed: true })),
      })),
    }, "lines");
    assert.doesNotMatch(free("article").text(), /À confirmer/);
    assert.match(free(".deck-budget-total").text(), /Total TVAC0,00\s€/);
  });
}
