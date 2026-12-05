import test from "node:test";
import assert from "node:assert/strict";
import { leadTimeLabel } from "../app/domain/lead-time";
import { productSpecs } from "../app/domain/specs";
import { demoProducts } from "../app/services/catalog.server";

test("le délai de la fiche s'affiche tel quel, préfixé de « Délai marque »", () => {
  assert.equal(leadTimeLabel("4-5 semaines"), "Délai marque : 4-5 semaines");
  assert.equal(leadTimeLabel("7-10 jours ouvrés"), "Délai marque : 7-10 jours ouvrés");
  assert.equal(leadTimeLabel("Sur demande"), "Délai marque : sur demande");
});

test("sans délai lisible sur la fiche, rien ne s'affiche", () => {
  assert.equal(leadTimeLabel(null), null);
  assert.equal(leadTimeLabel(""), null);
  assert.equal(leadTimeLabel("En stock"), null);
  assert.equal(leadTimeLabel("10-5 semaines"), null);
});

test("le délai quitte les caractéristiques : il est sous le prix", () => {
  const groups = productSpecs([
    { namespace: "custom", key: "lead_time", type: "single_line_text_field", value: "3 semaines", definition: { name: "Délai" } },
    { namespace: "custom", key: "designer", type: "single_line_text_field", value: "Studio", definition: { name: "Designer" } },
  ]);
  const labels = groups.flatMap((g) => g.specs.map((r) => r.label));
  assert.ok(!labels.includes("Délai"));
  assert.ok(labels.includes("Designer"));
});

test("en démonstration, certaines fiches ont un délai et d'autres non", () => {
  assert.ok(demoProducts.some((p) => p.leadTime?.startsWith("Délai marque : ")));
  assert.ok(demoProducts.some((p) => p.leadTime === null));
});

test("devis de démonstration : le délai suit la référence, une fiche sans délai ne montre rien", async () => {
  const { quoteLeadTimes } = await import("../app/services/dashboard.server");
  const { emptyQuote } = await import("../app/domain/quote");
  const line = (id: string, sku: string) => ({
    id, name: id, sku, detail: "", variantId: null, image: "", qty: 1, price: 100,
    discount: 0, taxable: true, requiresShipping: true, vatRate: 21, priceConfirmed: true,
    sourcePrice: null, sourceIncludesTax: false, chargePercent: null, sourceVatRate: null,
  });
  const state = {
    ...emptyQuote(),
    groups: [
      { id: "g1", section: "Salon", sectionId: "", selected: "a", syncQty: true, items: [line("a", "DEMO-102-1")] },
      { id: "g2", section: "Salon", sectionId: "", selected: "b", syncQty: true, items: [line("b", "DEMO-101-1")] },
    ],
  };
  const out = await quoteLeadTimes(null, true, JSON.stringify(state));
  assert.deepEqual(out, { "DEMO-102-1": "Délai marque : 3-4 semaines" });
  assert.deepEqual(await quoteLeadTimes(null, false, JSON.stringify(state)), {});
  assert.deepEqual(await quoteLeadTimes(null, true, "pas du json"), {});
});
