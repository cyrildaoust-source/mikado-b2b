import test from "node:test";
import assert from "node:assert/strict";
import { brandDemand, brandKey, cleanBrand, missingBrands, splitBrands } from "../app/domain/brand-demand";
import { emptyQuote, lineSchema, type QuoteState } from "../app/domain/quote";

const line = (id: string, vendor: string, variant = true) =>
  lineSchema.parse({
    id,
    name: id,
    qty: 1,
    price: 1000,
    discount: 0,
    vatRate: 21,
    vendor,
    variantId: variant ? "gid://shopify/ProductVariant/1" : null,
  });

function quote(lines: ReturnType<typeof line>[]): QuoteState {
  const s = emptyQuote();
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  s.groups = lines.map((l, i) => ({
    id: `g${i}`,
    section: "Salon",
    sectionId: "s",
    selected: l.id,
    syncQty: true,
    items: [l],
  })) as QuoteState["groups"];
  return s;
}

test("marques : une même marque quelle que soit l'écriture", () => {
  assert.equal(brandKey("&Tradition"), brandKey("And Tradition"));
  assert.equal(brandKey("Carl Hansen & Søn"), brandKey("carl hansen and son"));
  assert.notEqual(brandKey("Hay"), brandKey("Muuto"));
  assert.equal(cleanBrand("  Bolia  "), "Bolia");
  assert.equal(cleanBrand("  !! "), "");
});

test("marques : texte libre de « Ma pratique » découpé", () => {
  assert.deepEqual(splitBrands("Hay, Muuto et Gubi / Flos; Wever & Ducré"), [
    "Hay",
    "Muuto",
    "Gubi",
    "Flos",
    "Wever & Ducré",
  ]);
});

test("marques : demandée, citée, devisée et commandée, une fois par projet", () => {
  const rows = brandDemand({
    catalogue: ["HAY", "Muuto"],
    requests: [
      { userId: 1, brand: "Bolia", note: "canapé Cosima" },
      { userId: 2, brand: "bolia", note: "" },
    ],
    practice: [{ userId: 1, brands: "Hay, Bolia, USM" }],
    quotes: [
      { id: 10, status: "accepted", state: quote([line("a", "HAY"), line("b", "HAY"), line("c", "Bolia", false)]) },
      { id: 11, status: "draft", state: quote([line("d", "HAY")]) },
      { id: 12, status: "deleted", state: null },
    ],
  });
  const hay = rows.find((r) => r.brand === "HAY")!;
  assert.equal(hay.inCatalogue, true);
  assert.equal(hay.quoted, 2);
  assert.equal(hay.ordered, 1);
  assert.equal(hay.cited, 1);
  const bolia = rows.find((r) => r.brand === "Bolia")!;
  assert.equal(bolia.inCatalogue, false);
  assert.equal(bolia.requested, 2);
  assert.equal(bolia.quotedOff, 1);
  assert.equal(bolia.ordered, 1);
  assert.deepEqual(bolia.notes, ["canapé Cosima"]);
  assert.deepEqual(
    missingBrands(rows).map((r) => r.brand),
    ["Bolia", "USM"],
  );
  assert.equal(rows[0].brand, "HAY");
});
