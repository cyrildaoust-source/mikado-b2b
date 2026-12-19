import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import test from "node:test";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import sharp from "sharp";
import { ClientProposal } from "../app/components/ClientProposal";
import { QuoteDocument } from "../app/components/QuoteDocument";
import { clientQuote, fromClientQuote } from "../app/domain/client-quote";
import { DOCUMENT_MODELS } from "../app/domain/documents";
import { areaPrice } from "../app/domain/manual-pricing";
import { offerChanged } from "../app/domain/offer-drift";
import { lockPrices } from "../app/domain/pro";
import { applyChoices } from "../app/domain/proposal";
import {
  addToLot, clientView, emptyQuote, fiscalTotals, makeLot, quoteLineSchema, quoteSchema,
  readState, setDeliveryFee, type Line, type QuoteState,
} from "../app/domain/quote";
import { sheetRows } from "../app/domain/site-sheet";
import { draftInput } from "../app/services/shopify-api.server";

const costs = {
  materials: { hundredths: 375, unit: "l", unitCents: 1899 },
  labour: { hundredths: 133, unitCents: 1937 },
  subcontract: 856,
} satisfies NonNullable<Line["costBreakdown"]>;

function paint(fields: Partial<Line> = {}) {
  const sale = areaPrice("net", 3999, 250, 21, { unit: "l", show: false });
  assert.ok(sale);

  return quoteLineSchema.parse({
    id: "p", name: "Peinture", detail: "Fourniture sans pose", manualPreset: "paintOnly",
    manualRef: "Bleu 045", manualColor: "#3A5079", manualDelivery: "included",
    qty: 1, discount: 0, costBreakdown: costs, ...sale.patch, ...fields,
  });
}

function quote(...items: Line[]) {
  return quoteSchema.parse({
    ...emptyQuote(),
    shipping: { address1: "Avenue Brugmann 12", zip: "1180", city: "Uccle" },
    groups: [{ id: "g", section: "Salon", selected: "p", items }],
  });
}

function reload(state: QuoteState) {
  const saved = readState(JSON.stringify(lockPrices(state)));
  assert.ok(saved);

  return saved;
}

const share = (s: QuoteState) => clientQuote(clientView(s));
const customer = (s: QuoteState) => fromClientQuote(share(s));

function pdf(state: QuoteState, layout = DOCUMENT_MODELS.commercial.defaults) {
  return renderToStaticMarkup(createElement(QuoteDocument, {
    state, layout, number: "D-1", version: 1, issuedAt: new Date(0),
  }));
}

// Attendre les alternatives et les champs d'adresse, chargés à la demande hors du serveur Vite.
async function page(state: QuoteState) {
  const element = createElement(ClientProposal, {
    state: customer(state), seller: null, number: "D-1", publishedNumber: 1,
    issuedAt: null, expiresAt: state.validity, pdfHref: "/devis.pdf",
    confirmTo: "client@example.com", needsAddress: share(state).needsAddress,
  });

  const { query, dataRoutes } = createStaticHandler([{ path: "/d/test", element }]);
  const context = await query(new Request("http://localhost/d/test"));
  assert.ok(!(context instanceof Response));
  const router = createStaticRouter(dataRoutes, context);
  const output = new PassThrough();

  const stream = renderToPipeableStream(createElement(StaticRouterProvider, { context, router, hydrate: false }), {
    onAllReady: () => stream.pipe(output),
    onError: (error) => { output.destroy(error instanceof Error ? error : Error(String(error))); },
  });

  return text(output);
}

function curtains(detail: string, subcontract: number) {
  const state = quote(quoteLineSchema.parse({
    id: "p", name: "Rideaux en lin", manualPreset: "curtains", detail,
    qty: 1, discount: 0, vatRate: 21, price: 80000, costBreakdown: { subcontract },
  }));
  state.pdfPriceMode = "tvac";
  return reload(state);
}

test("rideaux au forfait : le contenu du prix est visible dès l’ouverture, le coût reste privé", async () => {
  const detail = "Le prix comprend le tissu, la confection sur mesure et la pose.";
  const state = curtains(detail, 54321);
  const revised = curtains(detail, 62780);
  const html = await page(state);
  const article = load(html)(".cp-product");
  article.find("details:not([open]), [hidden]").remove();
  assert.equal(article.text().split(detail).length, 2);
  assert.equal(article.find(".cp-price").length, 1);
  assert.match(article.find(".cp-price").text(), /968,00\s€\s*TVAC/);
  const document = load(pdf(state));
  assert.equal(document(".line-detail").text(), detail);
  assert.equal(document(".doc-product").length, 1);
  assert.match(document('[data-label="MONTANT"]').text(), /968,00\s€ TVAC/);
  assert.doesNotMatch(JSON.stringify(share(state)), /unitCost|costBreakdown|subcontract|54321/);
  assert.doesNotMatch(html + pdf(state), /543,21|256,79/);
  assert.deepEqual(share(state), share(revised));
  assert.equal(await page(revised), html);
  assert.equal(pdf(revised), pdf(state));
});

test("rideaux avec pose facultative : seule la case du client ajoute la pose au total", async () => {
  const state = curtains("Tissu et confection sur mesure.", 54321);
  const pose = quoteLineSchema.parse({
    id: "pose", name: "Pose des rideaux", qty: 1, discount: 0, vatRate: 21, price: 10000, requiresShipping: false,
  });
  state.extras = [{ ...pose, parent: "g", selected: false }];
  const article = load(await page(state))(".cp-product");
  assert.equal(article.find('.cp-option [role="checkbox"][aria-checked="false"]').length, 1);
  assert.match(article.find(".cp-option").text(), /Pose des rideaux.*Pas comprise dans le total/);
  assert.match(load(pdf(state))("tr.excluded .doc-product").text(), /Pose des rideaux/);
  article.find(".cp-option").remove();
  assert.doesNotMatch(article.text(), /pose/i);
  const client = customer(state);
  assert.equal(fiscalTotals(client).gross, 96800);
  assert.equal(fiscalTotals(applyChoices(client, { options: { pose: true } })).gross, 108900);
});

test("choix du client : un seul titre, deux références et une option indépendante", async () => {
  const state = quote(
    paint({ name: "Peinture et pose murs - Bleu 045", detail: "Peinture et pose murs\nSous-couche puis deux couches." }),
    paint({ id: "sable", name: "Peinture et pose murs", manualRef: "Sable 781", manualColor: "#AABBCC" }),
  );

  state.extras = [{ ...paint({ id: "sup", name: "Protection", manualRef: undefined }), parent: "g", selected: false }];
  const article = load(await page(state))(".cp-product").first();
  const visible = article.text();
  assert.match(visible, /Choisissez une seule variante/);
  assert.match(visible, /Options facultatives/);

  for (const label of ["Peinture et pose murs", "Bleu 045", "Sable 781", "Sous-couche puis deux couches.", "Protection"])
    assert.equal(visible.split(label).length, 2, label);

  assert.equal(article.find('[role="radio"]').length, 2);
  assert.equal(article.find('[role="radio"][aria-checked="true"]').length, 1);
  assert.equal(article.find('[role="checkbox"][aria-checked="false"]').length, 1);
  assert.match(article.find(".cp-choice.is-on").next().text(), /Sous-couche/);
  assert.equal(state.groups[0].items[0].manualRef, "Bleu 045");
});

test("le lien conserve les noms des deux modèles proposés en variante", async () => {
  const html = await page(quote(paint({ name: "Modèle A" }), paint({ id: "b", name: "Modèle B" })));
  assert.match(html, /class="cp-title">Modèle A</);
  assert.match(html, /class="cp-title">Modèle B</);
});

test("la page client reprend le choix de prix du PDF sans modifier le statut du client", async () => {
  const state = quote(paint({ price: 10000, areaPricing: undefined }));
  const person = { ...state, pdfPriceMode: "htva" as const };
  const company = { ...state, customerVat: "BE0123456749", pdfPriceMode: "tvac" as const };
  assert.equal(share(person).proClient, false);
  assert.equal(share(company).proClient, true);
  assert.match(await page(person), /100,00\s€<small>HTVA/);
  const gross = await page(company);
  assert.match(gross, /121,00\s€<small>TVAC/);
  assert.doesNotMatch(gross, /Total HTVA|BE0123456749/);
});

test("page client : le prix unitaire avant remise et le montant remisé portent chacun leur mention", async () => {
  const state = quote(paint({ qty: 2, price: 10000, discount: 10, areaPricing: undefined }));
  const tvac = await page({ ...state, pdfPriceMode: "tvac" });
  assert.match(tvac, /217,80\s€<small>TVAC/);
  assert.match(tvac, /2 × 121,00\s€ TVAC · remise 10 %/);
  const htva = await page({ ...state, pdfPriceMode: "htva" });
  assert.match(htva, /180,00\s€<small>HTVA/);
  assert.match(htva, /2 × 100,00\s€ HTVA · remise 10 %/);
});

test("la proposition demande une adresse uniquement pour une livraison sans adresse connue", async () => {
  const state = quote(paint());
  assert.doesNotMatch(await page(state), /name="shipAddress1"/);
  state.shipping = emptyQuote().shipping;
  assert.match(await page(state), /name="shipAddress1"/);

  const pickup = quote(paint({ manualDelivery: "pickup" }));
  pickup.shipping = emptyQuote().shipping;
  assert.doesNotMatch(await page(pickup), /name="shipAddress1"/);
});

test("à montant égal, un calcul privé en litres donne les mêmes sorties client et chantier qu’un forfait", async () => {
  const state = reload(quote(paint()));
  const fixed = reload(quote(paint({ areaPricing: undefined, costBreakdown: undefined, manualPreset: undefined })));
  const [line] = state.groups[0].items;
  assert.deepEqual(line.costBreakdown, costs);
  assert.equal(line.unitCost, 10553);
  assert.equal(line.areaPricing?.unit, "l");
  assert.equal(line.price, 9998);
  assert.equal(offerChanged(state, fixed), false);
  assert.deepEqual(share(state), share(fixed));
  assert.doesNotMatch(JSON.stringify(share(state)), /areaPricing|unitCost|manualPreset|costBreakdown|subcontract|labour|materials/);
  assert.equal(pdf(state), pdf(fixed));
  assert.equal(pdf(customer(state)), pdf(customer(fixed)));
  assert.equal(await page(state), await page(fixed));
  assert.doesNotMatch(pdf(state) + await page(state), /Vérifier le taux|Cette ligne reste à 21 %|autoliquidation/);
  assert.deepEqual(draftInput(state, "D-1", "test"), draftInput(fixed, "D-1", "test"));
  assert.deepEqual(sheetRows(state, "chantier", null), sheetRows(fixed, "chantier", null));
  assert.equal(sheetRows(state, "interne", null)[0].coutPro, 10553);
});

test("les anciens métrages conservent leur surface mais le lien n’envoie plus le tarif unitaire", async () => {
  const state = reload(quote(paint({ areaPricing: { hundredths: 250, unitCents: 3999 } })));
  assert.deepEqual(share(state).groups[0].items[0].areaPricing, { hundredths: 250 });

  for (const html of [pdf(state), pdf(customer(state)), await page(state)]) {
    assert.match(html, /2,5 m²/);
    assert.doesNotMatch(html, /39,99/);
  }
});

test("le partage explicite ne montre que la quantité et le tarif de vente dans la base saisie", async () => {
  for (const field of ["net", "gross"] as const) {
    const price = areaPrice(field, 3999, 250, 21, { unit: "l", show: true });
    assert.ok(price);
    const state = reload(quote(paint(price.patch)));
    const hidden = quote(paint({ ...price.patch, areaPricing: { ...price.patch.areaPricing, show: false } }));
    const withoutCosts = quote(paint({ ...price.patch, costBreakdown: undefined }));
    assert.equal(offerChanged(state, hidden), true);
    assert.equal(offerChanged(state, withoutCosts), false);
    assert.deepEqual(share(state), share(withoutCosts));
    assert.deepEqual(share(state).groups[0].items[0].areaPricing, price.patch.areaPricing);
    assert.deepEqual(fiscalTotals(state), fiscalTotals(customer(state)));
    assert.equal(pdf(state), pdf(withoutCosts));
    assert.equal(pdf(customer(state)), pdf(customer(withoutCosts)));
    assert.deepEqual(draftInput(state, "D-1", "test", true), draftInput(hidden, "D-1", "test", true));
    const expected = field === "net" ? /2,5 L × 39,99\s€ HTVA/ : /2,5 L × 39,99\s€ TVAc/;

    for (const html of [pdf(state), pdf(customer(state)), await page(state)]) {
      assert.match(html, expected);
      assert.doesNotMatch(html, /18,99|19,37|8,56|105,53|3,75 L|1,33 h/);
    }

    assert.doesNotMatch(pdf(state, { ...DOCUMENT_MODELS.commercial.defaults, prices: "total" }), /39,99/);
  }
});

test("les lots et la franchise ne transmettent pas les tarifs masqués", async () => {
  const sale = areaPrice("net", 3999, 250, 21, { unit: "l", show: true });
  assert.ok(sale);
  const state = quote(paint(sale.patch));
  const lot = makeLot(state, "p", "lot");
  const franchise = { ...state, vatFranchise: true };

  assert.deepEqual(share(lot).groups[0].items[0].parts?.[0].areaPricing, { hundredths: 250, unit: "l" });
  assert.deepEqual(share(franchise).groups[0].items[0].areaPricing, { hundredths: 250, unit: "l" });

  for (const q of [lot, franchise]) {
    assert.match(await page(q), /2,5 L/);
    assert.doesNotMatch(await page(q), /39,99/);
  }
});

test("la photo du lot et la teinte de l’alternative suivent la version enregistrée, avec leurs références", async () => {
  const bytes = await sharp({ create: { width: 4, height: 3, channels: 3, background: "#C1BCA0" } }).jpeg().toBuffer();
  const manualPhoto = "data:image/jpeg;base64," + bytes.toString("base64");

  const state = reload(makeLot(quote(
    paint({ manualPhoto }), paint({ id: "a", manualRef: "Sable 781", manualColor: "#AABBCC", manualDelivery: "pickup" }),
  ), "p", "lot"));

  const change = (patch: Partial<Line>) => {
    const draft = structuredClone(state);
    Object.assign(draft.groups[0].items[0].parts![0], patch);

    return offerChanged(state, reload(draft));
  };

  assert.equal(change({ costBreakdown: { subcontract: 23871 } }), false);
  assert.equal(change({ manualRef: "Sable 782" }), true);
  assert.equal(change({ manualDelivery: "pickup" }), true);
  assert.equal(change({ manualPhoto: undefined }), true);
  const edited = structuredClone(state);
  edited.groups[0].items[1].manualColor = "#AABBFF";
  assert.equal(offerChanged(state, reload(edited)), true);
  const [lot, alt] = share(state).groups[0].items;
  const component = lot.parts?.[0];
  assert.ok(component && "manualPhoto" in component);
  assert.equal(component.manualPhoto, manualPhoto);
  assert.equal("manualColor" in component, false);
  assert.ok("manualColor" in alt);
  assert.equal(alt.manualColor, "#AABBCC");
  assert.doesNotMatch(JSON.stringify(share(state)), /areaPricing|unitCost|manualPreset|costBreakdown/);

  for (const html of [pdf(state), pdf(customer(state)), await page(state)]) {
    assert.ok(html.includes(manualPhoto));
    assert.match(html, /Bleu 045 · Livraison incluse/);
    assert.match(html, /Sable 781 · Retrait en magasin/);
    assert.match(html, /%23AABBCC/);
    assert.doesNotMatch(html, /2,5 L|39,99|105,53/);
  }

  const [order] = draftInput(state, "D-1", "test").lineItems;
  assert.ok("originalUnitPriceWithCurrency" in order);
  assert.equal(order.requiresShipping, true);
  assert.equal(order.quantity, 1);
  assert.equal(order.originalUnitPriceWithCurrency.amount, "99.98");
  assert.deepEqual(order.customAttributes, [{ key: "Teinte et référence", value: "Bleu 045" }]);
  assert.doesNotMatch(JSON.stringify(order), /manualPhoto|base64|areaPricing|unitCost|costBreakdown/);
});

test("le lien recalcule les frais comme le devis avec livraison comprise, retrait, supplément ou option", () => {
  const base = makeLot(quote(
    paint(), paint({ id: "pickup", manualDelivery: "pickup" }), paint({ id: "extra", manualDelivery: "extra" }),
  ), "p", "lot");

  const chargeable = (id: string) => paint({ id, manualDelivery: "extra", price: 10000, areaPricing: undefined });
  const state = addToLot(base, "lot", [chargeable("part")]);
  state.extras = [
    { ...chargeable("o"), parent: "g", selected: false },
    { ...paint({ id: "free" }), parent: "g", selected: true },
    { ...paint({ id: "service", manualDelivery: "none" }), selected: true },
  ];
  const sent = reload(setDeliveryFee(state, true, "fee", 5));
  assert.doesNotMatch(JSON.stringify(share(sent)), /areaPricing|unitCost|manualPreset|costBreakdown/);

  for (const [choice, fee] of [["lot", 500], ["pickup", 0], ["extra", 500]] as const) {
    for (const enabled of [false, true]) {
      const choices = { groups: { g: choice }, options: { o: enabled } };
      const internal = applyChoices(sent, choices);
      const external = applyChoices(customer(sent), choices);
      assert.equal(external.extras.find((e) => e.deliveryFee)?.price, fee + (enabled ? 500 : 0));
      assert.deepEqual(fiscalTotals(external), fiscalTotals(internal));
    }
  }
});
