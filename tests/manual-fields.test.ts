import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { areaPrice, breakdownCost, type ManualUnit } from "../app/domain/manual-pricing";
import { lockPrices } from "../app/domain/pro";
import {
  addToLot, emptyQuote, fiscalTotals, grossUnit, LINE_PRICE_MAX, lineSchema, localDraftSchema,
  makeLot, MAX_AREA_HUNDREDTHS, needsDeliveryAddress, quoteLineSchema, quoteSchema, readState,
  setChargeMode, setDeliveryFee, type Line,
} from "../app/domain/quote";
import { sheetRows } from "../app/domain/site-sheet";

const costs = {
  materials: { unit: "l", hundredths: 250, unitCents: 1599 },
  labour: { hundredths: 150, unitCents: 4001 },
  subcontract: 5000,
} satisfies NonNullable<Line["costBreakdown"]>;

const product = {
  id: "p", name: "Peinture du salon", qty: 1, discount: 0, vatRate: 21, price: 25000,
};

function quote(fields: Partial<Line>) {
  return quoteSchema.parse({
    ...emptyQuote(),
    groups: [{ id: "g", section: "Salon", selected: product.id, items: [{ ...product, ...fields }] }],
  });
}

test("les quantités décimales donnent un forfait unique dans chaque unité, en HTVA ou en TVAc", () => {
  const units: ManualUnit[] = ["m2", "l", "roll", "m", "h", "piece"];

  for (const unit of units) {
    const net = areaPrice("net", 3999, 250, 21, { unit, show: false });
    const gross = areaPrice("gross", 3999, 250, 21, { unit, show: true });
    assert.ok(net && gross);
    assert.equal(net.net, 9998);
    assert.equal(gross.gross, 9998);

    for (const sale of [net, gross]) {
      const state = readState(JSON.stringify(lockPrices(quote(sale.patch))));
      assert.ok(state);
      const [line] = state.groups[0].items;
      assert.equal(line.qty, 1);
      assert.deepEqual(line.areaPricing, { hundredths: 250, unitCents: 3999, unit, show: sale === gross });
      assert.equal(fiscalTotals(state).gross, sale.gross);
    }
  }

  const old = { hundredths: 250, unitCents: 3999 };
  assert.deepEqual(quote({ areaPricing: old }).groups[0].items[0].areaPricing, old);
  assert.equal(quote({ areaPricing: { ...old, unit: "l" } }).groups[0].items[0].areaPricing?.show, false);
  assert.equal(areaPrice("net", LINE_PRICE_MAX, 101, 21, { unit: "l", show: false }), undefined);
});

test("chaque poste du coût HTVA est arrondi avant l’addition et un coût nul reste connu", () => {
  assert.equal(breakdownCost({}), undefined);
  assert.equal(breakdownCost({ subcontract: 0 }), 0);
  assert.equal(breakdownCost({ labour: { hundredths: 100, unitCents: 0 } }), 0);
  assert.equal(breakdownCost(costs), 3998 + 6002 + 5000);
  assert.equal(breakdownCost({ subcontract: LINE_PRICE_MAX }), LINE_PRICE_MAX);

  for (const invalid of [
    { subcontract: -1 }, { subcontract: 0.1 }, { subcontract: LINE_PRICE_MAX + 1 },
    { ...costs, subcontract: LINE_PRICE_MAX },
    { materials: { ...costs.materials, unitCents: 1.5 } },
    { labour: { hundredths: 0, unitCents: 100 } },
    { labour: { hundredths: MAX_AREA_HUNDREDTHS + 1, unitCents: 1 } },
    { labour: { hundredths: 101, unitCents: LINE_PRICE_MAX } },
  ]) {
    assert.equal(breakdownCost(invalid), undefined);
    assert.equal(quoteLineSchema.safeParse({ ...product, costBreakdown: invalid }).success, false);
  }
});

test("la ventilation remplace un total périmé, sans modifier le prix de vente ni les fiches publiques", () => {
  const fields = { unitCost: 1, costBreakdown: costs, qty: 2 };
  const draft = localDraftSchema.parse({ ...quote(fields), project: "" });
  const line = draft.groups[0].items[0];
  assert.equal(line.unitCost, 15000);
  assert.deepEqual(line.costBreakdown, costs);
  const without = quote({ qty: 2 });
  assert.deepEqual(fiscalTotals(draft), fiscalTotals(without));
  assert.equal(sheetRows(draft, "interne", null)[0].coutPro, 30000);
  assert.deepEqual(sheetRows(draft, "chantier", null), sheetRows(without, "chantier", null));
  assert.deepEqual(lineSchema.parse({ ...product, ...fields }), lineSchema.parse({ ...product, qty: 2 }));
  assert.equal(quote({ unitCost: 17000 }).groups[0].items[0].unitCost, 17000);
});

test("une prestation remise au forfait retrouve le tarif TVAc, son unité et ses coûts après sauvegarde", () => {
  const sale = areaPrice("gross", 3, 250, 21, { unit: "h", show: false });
  assert.ok(sale);

  const state = quoteSchema.parse({
    ...emptyQuote(),
    extras: [{ ...product, ...sale.patch, selected: true, costBreakdown: costs, manualDelivery: "none" }],
  });

  const saved = readState(JSON.stringify(setChargeMode(state, "p", "percent")));
  assert.ok(saved);
  assert.equal(saved.extras[0].areaPricing, undefined);
  const [restored] = setChargeMode(saved, "p", "fixed").extras;
  assert.deepEqual(restored.areaPricing, sale.patch.areaPricing);
  assert.equal(grossUnit(restored), 8);
  assert.deepEqual(restored.costBreakdown, costs);
  assert.equal(restored.unitCost, 15000);
  assert.equal(restored.requiresShipping, false);
});

test("livraison comprise et retrait restent hors frais proportionnels, y compris dans les lots et options", () => {
  for (const mode of ["included", "extra", "pickup", "none"] as const) {
    const shipped = mode === "included" || mode === "extra";
    const state = quote({ manualDelivery: mode, requiresShipping: !shipped });
    assert.equal(state.groups[0].items[0].requiresShipping, shipped);
    assert.equal(needsDeliveryAddress(state), shipped);
    assert.equal(setDeliveryFee(state, true, "fee", 5).extras[0].price, mode === "extra" ? 1250 : 0);
  }

  const line = quote({ manualDelivery: "included", costBreakdown: costs, manualColor: "#bca472",
    manualRef: "Sable", manualPreset: "paint", areaPricing: { hundredths: 100, unitCents: 25000, unit: "m2", show: false } });

  const lot = addToLot(makeLot(line, "p", "lot"), "lot", [
    quoteLineSchema.parse({ ...product, id: "addition", manualDelivery: "extra", price: 10000 }),
  ]);

  const option = { ...product, id: "option", selected: true, parent: "g", manualDelivery: "included" };

  const withFee = setDeliveryFee(lot, true, "fee");
  const service = { ...product, id: "installation", chargePercent: 10, selected: true };
  const state = quoteSchema.parse({ ...withFee, extras: [...withFee.extras, option, service] });

  assert.equal(state.extras[0].price, 500);
  assert.equal(state.extras[2].price, 6000);
  assert.equal(sheetRows(state, "chantier", null)[1].reference, "Sable");
  assert.equal(sheetRows(state, "interne", null)[1].reference, "Sable");
  const [head] = state.groups[0].items;
  const part = head.parts?.[0];
  assert.ok(part);

  for (const key of ["unitCost", "costBreakdown", "manualColor", "manualRef", "manualPreset", "manualDelivery", "areaPricing"] as const) {
    assert.equal(head[key], undefined);
    assert.deepEqual(part[key], line.groups[0].items[0][key]);
  }
});

test("seuls une référence courte, une teinte hexadécimale et une vignette JPEG bornée sont admises", async () => {
  async function photo(width: number, metadata = false) {
    const image = sharp({ create: { width, height: 2, channels: 3, background: "#ABCDEF" } });
    const bytes = await (metadata ? image.withMetadata() : image).jpeg().toBuffer();

    return "data:image/jpeg;base64," + bytes.toString("base64");
  }

  const manualPhoto = await photo(420);
  const state = quote({ manualPhoto, manualColor: "#ABCDEF", manualRef: "  Vert  " });
  const saved = readState(JSON.stringify(state));
  assert.equal(saved?.groups[0].items[0].manualPhoto, manualPhoto);
  assert.equal(saved?.groups[0].items[0].manualRef, "Vert");

  for (const invalid of [
    { manualColor: "#abc" }, { manualColor: "red" }, { manualRef: "x".repeat(121) },
    { manualPhoto: "https://example.com/image.jpg" }, { manualPhoto: "data:image/jpeg;base64,/9j/AAAA" },
    { manualPhoto: manualPhoto.replace("jpeg", "svg+xml") }, { manualPhoto: manualPhoto + "x".repeat(45000) },
    { manualPhoto: await photo(421) }, { manualPhoto: await photo(10, true) },
    { manualPreset: "unknown" }, { manualDelivery: "unknown" },
  ]) assert.equal(quoteLineSchema.safeParse({ ...product, ...invalid }).success, false);
});
