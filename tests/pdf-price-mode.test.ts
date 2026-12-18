import assert from "node:assert/strict";
import test from "node:test";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteDocument } from "../app/components/QuoteDocument";
import { emptyQuote, quoteSchema, setDeliveryFee, type QuoteState } from "../app/domain/quote";
import { defaultPdfPriceMode } from "../app/domain/quote-prices";

const chair = { id: "c", name: "Chaise", qty: 3, price: 10000, discount: 10, vatRate: 21 };

function quote() {
  return quoteSchema.parse({
    ...emptyQuote(),
    client: "Lina Bertrand",
    groups: [{ id: "g", section: "Salon", selected: "c", items: [chair] }],
  });
}

function pdf(state: QuoteState, issuedAt?: Date) {
  return load(renderToStaticMarkup(createElement(QuoteDocument, { state, number: "D1", version: 1, issuedAt })));
}

test("les prix sont proposés TVAC pour tous les clients et le choix explicite prime", () => {
  const person = quote();
  const company = { ...person, company: "Atelier SRL" };
  assert.equal(defaultPdfPriceMode(person), "tvac");
  assert.equal(defaultPdfPriceMode(company), "tvac");
  assert.equal(defaultPdfPriceMode({ ...person, customerVat: "BE0123456749" }), "tvac");
  assert.equal(defaultPdfPriceMode({ ...company, pdfPriceMode: "htva" }), "htva");
  assert.equal(defaultPdfPriceMode(quoteSchema.parse({ ...person, pdfPriceMode: "htva" })), "htva");
  assert.equal(defaultPdfPriceMode(quoteSchema.parse({ ...company, pdfPriceMode: "tvac" })), "tvac");
  assert.equal(quoteSchema.safeParse({ ...person, pdfPriceMode: "autre" }).success, false);
});

test("aperçu TVAC pour particuliers et sociétés, ancienne version figée sans mode toujours en HTVA", () => {
  const state = quote();
  assert.match(pdf(state)("tbody").text(), /121,00\s€ TVAC/);
  assert.match(pdf({ ...state, company: "Atelier SRL" })("tbody").text(), /121,00\s€ TVAC/);
  assert.match(pdf(state, new Date(0))("tbody").text(), /100,00\s€ HTVA/);
});

test("remise, option et livraison changent de présentation sans changer le montant à payer", () => {
  const state = setDeliveryFee(quoteSchema.parse({
    ...quote(), payment: "deposit", depositPercent: 40,
    extras: [{ ...chair, id: "o", parent: "g", name: "Coussin", selected: true, qty: 1, price: 1000, discount: 0 }],
  }), true, "liv", 5);
  const gross = pdf({ ...state, pdfPriceMode: "tvac" }, new Date(0));
  const net = pdf({ ...state, pdfPriceMode: "htva" }, new Date(0));
  const firstLine = (doc: typeof gross) => doc("tbody tr.retained").first().children("[data-label]")
    .map((_, cell) => doc(cell).text().replaceAll(/\s/g, " ")).get();
  assert.doesNotMatch(gross("article").text(), /HTVA|hors TVA/i);
  assert.deepEqual(firstLine(gross), ["3", "121,00 € TVAC", "10 %", "326,70 € TVACAprès remise"]);
  assert.deepEqual(firstLine(net), ["3", "100,00 € HTVA", "10 %", "270,00 € HTVAAprès remise"]);
  assert.match(gross(".section-total").text(), /326,70\s€ TVAC/);
  assert.match(gross(".docsummary").text(), /Options et prestations retenues12,10\s€ TVAC/);
  assert.match(gross(".docsummary").text(), /Livraison \+ installation16,94\s€ TVAC/);
  assert.match(net(".docsummary").text(), /Livraison \+ installation14,00\s€ HTVA/);
  assert.match(net(".docsummary").text(), /Total hors TVA294,00\s€/);
  for (const doc of [gross, net]) {
    const recap = doc(".docsummary").text();
    assert.match(recap, /Total TVAC355,74\s€/);
    assert.match(recap, /21 %.*61,74\s€/);
    assert.match(recap, /Acompte.*142,30\s€.*Solde.*213,44\s€/);
  }
});

test("le tarif au mètre et l’écart d’une alternative suivent le mode du PDF", () => {
  const fabric = {
    ...chair, name: "Tissu", qty: 1, discount: 0,
    areaPricing: { unit: "m", hundredths: 250, unitCents: 4000, show: true },
  };
  const other = { ...fabric, id: "b", name: "Velours", price: 12000, areaPricing: undefined };
  const doc = pdf(quoteSchema.parse({
    ...quote(), pdfPriceMode: "tvac",
    groups: [{ id: "g", section: "Salon", selected: "c", items: [fabric, other] }],
  }));
  assert.match(doc("tbody").text(), /2,5 m × 48,40\s€ TVAC/);
  assert.match(doc(".excluded").text(), /Écart \+24,20\s€ TVAC/);
  assert.match(doc(".excluded-price").text(), /145,20\s€ TVAC/);
  assert.doesNotMatch(doc("table").text(), /REMISE|Après remise/);
  assert.match(doc(".doc-total").text(), /Total TVAC121,00\s€/);
});

test("en mode TVAC, un taux inconnu ne transforme pas le prix hors taxe en prix TVAC", () => {
  const state = quote();
  state.groups[0].items[0].vatRate = null;
  const doc = pdf(state);
  assert.match(doc("tbody").text(), /À vérifier/);
  assert.doesNotMatch(doc("tbody, .docsummary").text(), /€ TVAC/);
});

test("les prix et remises sont lisibles dans les trois langues du devis", () => {
  const state = quote();
  state.groups[0].items[0].discount = 12.5;
  for (const [language, label, rate, after] of [
    ["fr", "TVAC", "12,5 %", "Après remise"],
    ["nl", "incl. btw", "12,5 %", "Na korting"],
    ["en", "incl. VAT", "12.5 %", "After discount"],
  ] as const) {
    const row = pdf({ ...state, language })("tr.retained").first();
    assert.equal(row.text().split(label).length - 1, 2);
    assert.ok(row.text().includes(rate));
    assert.ok(row.text().includes(after));
  }
});

test("un lot à taux mixtes conserve le prix catalogue TVAC malgré l’arrondi du prix HTVA", () => {
  const part = {
    ...chair, id: "p", qty: 2, price: 4132, discount: 0,
    sourcePrice: 5000, sourceIncludesTax: true, sourceVatRate: 21, fromShopGrossPrice: true,
  };
  const book = { id: "b", name: "Livre", qty: 1, price: 1000, discount: 0, vatRate: 6 };
  const lot = { ...chair, name: "Coin lecture", qty: 2, discount: 0, parts: [part, book] };
  const state = quoteSchema.parse({
    ...quote(), taxPolicy: "historical", pdfPriceMode: "tvac",
    groups: [{ id: "g", section: "Salon", selected: "c", items: [lot] }],
  });
  const doc = pdf(state, new Date(0));
  assert.match(doc("tbody tr.lot-head").text(), /110,60\s€.*221,20\s€/);
  assert.match(doc(".docsummary").text(), /Total TVAC221,20\s€/);
  assert.match(doc(".docsummary").text(), /Dont TVA à 6 %1,20\s€/);
  assert.match(doc(".docsummary").text(), /Dont TVA à 21 %34,71\s€/);
});

test("la franchise conserve son libellé et son total, même avec un choix de prix enregistré", () => {
  const doc = pdf({ ...quote(), pdfPriceMode: "tvac", vatFranchise: true });
  assert.match(doc("article").text(), /TVA non applicable/);
  assert.doesNotMatch(doc("article").text(), /HTVA|TVAC|21 %/i);
  assert.match(doc(".doc-total").text(), /Total326,70\s€/);
});
