import assert from "node:assert/strict";
import test from "node:test";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ManualCosts } from "../app/components/quote/ManualCosts";
import { presets, type ManualPreset } from "../app/components/quote/manual-presets";
import { deliveries, saleUnits } from "../app/domain/manual-display";
import { manualPrice } from "../app/domain/manual-pricing";
import { quoteLineSchema, type Line } from "../app/domain/quote";
import { en } from "../app/i18n/en";
import { nl } from "../app/i18n/nl";

const item = { id: "p", name: "Peinture", price: 50000, qty: 1, discount: 0 };

function render(preset: ManualPreset, line?: Line) {
  return load(renderToStaticMarkup(createElement(ManualCosts, {
    preset, line, net: line?.price, manualGross: line?.manualGross, onChange() {},
  })));
}

test("les modèles suggèrent les postes sans renseigner les montants de l’architecte", () => {
  for (const { id, material, labour, subcontract } of presets) {
    const form = render(id);
    assert.equal(form("select[name=materialUnit]").val(), material);
    assert.equal(form("input[name=hours]").length, labour ? 1 : 0);
    assert.equal(form("input[name=subcontract]").length, subcontract ? 1 : 0);
    assert.equal(form("input[name=cost]").length, id === "custom" ? 1 : 0);
    assert.equal(form("input").toArray().every((input) => form(input).val() === ""), true);
  }
});

test("la marge tient compte des quantités et de la remise, les coûts unitaires restent intacts", () => {
  const form = render("paint", quoteLineSchema.parse({
    ...item, qty: 2, discount: 10,
    costBreakdown: {
      materials: { unit: "l", hundredths: 500, unitCents: 1800 },
      labour: { hundredths: 600, unitCents: 3500 },
    },
  }));

  assert.equal(form("input[name=materialQty]").val(), "5,00");
  assert.equal(form("input[name=hourlyCost]").val(), "35,00");
  assert.deepEqual(form("output").toArray().map((output) => form(output).text().replace(/\s/g, " ")), ["90,00 €", "210,00 €"]);
  assert.match(form("section").text(), /Coût total 600,00\s€Marge estimée 300,00\s€/);
});

test("un coût nul permet de calculer la marge sur le TVAc exact, un coût inconnu ne le permet pas", () => {
  const line = { ...item, ...manualPrice("gross", 3).patch, qty: 3 };
  const unknown = render("custom", quoteLineSchema.parse(line));
  assert.doesNotMatch(unknown("section").text(), /Marge estimée/);
  const zero = render("custom", quoteLineSchema.parse({ ...line, unitCost: 0 }));
  assert.match(zero("section").text(), /Marge estimée 0,07\s€/);
});

test("les libellés indirects des modèles, unités et livraisons existent en anglais et néerlandais", () => {
  const labels = presets.flatMap(({ label, description }) => [label, description]);

  for (const text of [...labels, ...Object.values(saleUnits), ...Object.values(deliveries)]) {
    if (text) assert.ok(text in en && text in nl, text);
  }
});
