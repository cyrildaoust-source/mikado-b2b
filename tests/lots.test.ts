import test from "node:test";
import assert from "node:assert/strict";
import {
  addToLot,
  emptyQuote,
  fiscalTotals,
  lineSchema,
  makeLot,
  quoteSchema,
  removeLine,
  selectedLines,
  setQuantity,
  totals,
  type QuoteState,
} from "../app/domain/quote";
import { clientQuote, fromClientQuote } from "../app/domain/client-quote";
import { applyChoices } from "../app/domain/proposal";
import { lockPrices, proBilling, publicMerchandise } from "../app/domain/pro";
import { goods } from "../app/domain/orders";
import type { Line } from "../app/domain/quote";

const line = (id: string, price: number, extra: Partial<Line> = {}) =>
  lineSchema.parse({
    id,
    name: id,
    qty: 1,
    price,
    discount: 0,
    vatRate: 21,
    variantId: `gid://shopify/ProductVariant/${id.length}${price}`,
    ...extra,
  });

/** Lampadaires 200 + 60 cm en lot, un 260 cm en alternative (exemple de Cyril). */
function lamps(): QuoteState {
  let s = quoteSchema.parse({
    ...emptyQuote(),
    schemaVersion: 2,
    groups: [
      {
        id: "g",
        sectionId: "salon",
        section: "Salon",
        selected: "a200",
        items: [line("a200", 83000), line("a260", 112000)],
      },
    ],
    extras: [],
  });
  s = makeLot(s, "a200", "lot");
  s = addToLot(s, "lot", [line("a60", 51000)]);
  return quoteSchema.parse({
    ...s,
    groups: s.groups.map((g) => ({
      ...g,
      items: g.items.map((i) => (i.id === "lot" ? { ...i, name: "Lampadaires Arc" } : i)),
    })),
  });
}

test("un lot fait un seul choix au prix de ses produits", () => {
  const s = lamps();
  const lot = s.groups[0].items[0];
  assert.equal(lot.id, "lot");
  assert.equal(s.groups[0].selected, "lot");
  assert.equal(lot.price, 134000);
  assert.deepEqual(lot.parts?.map((p) => p.id), ["a200", "a60"]);
  assert.equal(totals(s).total, 134000);
  assert.equal(fiscalTotals(s).tax, 28140);
});

test("la quantité et la remise du lot valent pour chacun de ses produits", () => {
  let s = setQuantity(lamps(), "lot", 2);
  s = quoteSchema.parse({
    ...s,
    groups: s.groups.map((g) => ({
      ...g,
      items: g.items.map((i) => (i.id === "lot" ? { ...i, discount: 10 } : i)),
    })),
  });
  const lines = selectedLines(s);
  assert.deepEqual(
    lines.map((l) => [l.id, l.qty, l.discount]),
    [
      ["a200", 2, 10],
      ["a60", 2, 10],
    ],
  );
  assert.equal(totals(s).total, Math.round(83000 * 2 * 0.9) + Math.round(51000 * 2 * 0.9));
  // L'alternative suit la quantité du lot (quantités liées).
  assert.equal(s.groups[0].items[1].qty, 2);
});

test("la quantité d'un produit du lot reste celle d'un lot", () => {
  const s = setQuantity(lamps(), "a60", 2);
  const lot = s.groups[0].items[0];
  assert.equal(lot.qty, 1);
  assert.equal(lot.parts?.[1].qty, 2);
  assert.equal(totals(s).total, 83000 + 2 * 51000);
});

test("l'alternative retenue remplace tout le lot", () => {
  const s = quoteSchema.parse({ ...lamps(), groups: [{ ...lamps().groups[0], selected: "a260" }] });
  assert.equal(totals(s).total, 112000);
  assert.deepEqual(selectedLines(s).map((l) => l.id), ["a260"]);
});

test("retirer un produit du lot, puis le dernier, retire le lot", () => {
  let s = removeLine(lamps(), "a60");
  assert.equal(s.groups[0].items[0].price, 83000);
  s = removeLine(s, "a200");
  assert.deepEqual(s.groups[0].items.map((i) => i.id), ["a260"]);
  assert.equal(s.groups[0].selected, "a260");
});

test("Shopify et les commandes par marque reçoivent chaque produit du lot", () => {
  const s = lamps();
  assert.deepEqual(goods(s).map((l) => l.name), ["a200", "a60"]);
  assert.ok(selectedLines(s).every((l) => l.variantId));
});

test("la page du client montre le lot et calcule le même total", () => {
  const s = lamps();
  const c = clientQuote(s);
  assert.deepEqual(c.groups[0].items[0].parts?.map((p) => p.name), ["a200", "a60"]);
  assert.equal(JSON.stringify(c).includes("ProductVariant"), false);
  const back = fromClientQuote(c);
  assert.equal(totals(back).total, 134000);
  assert.equal(totals(applyChoices(back, { groups: { g: "a260" } })).total, 112000);
});

test("le prix pro et le verrou des prix comptent les produits du lot", () => {
  const catalogue = (id: string, price: number) =>
    line(id, price, { sourcePrice: price, sourceIncludesTax: false });
  let s = quoteSchema.parse({
    ...emptyQuote(),
    groups: [
      { id: "g", sectionId: "s", section: "S", selected: "x", items: [catalogue("x", 10000)] },
    ],
    extras: [],
  });
  s = addToLot(makeLot(s, "x", "lot"), "lot", [catalogue("y", 5000)]);
  assert.equal(publicMerchandise(s), 15000);
  assert.equal(proBilling(s, 10).merchandisePro, 13500);
  const tampered = {
    ...s,
    groups: s.groups.map((g) => ({
      ...g,
      items: g.items.map((i) => ({
        ...i,
        parts: i.parts?.map((p) => ({ ...p, price: 1 })),
      })),
    })),
  };
  const locked = quoteSchema.parse(lockPrices(tampered));
  assert.equal(locked.groups[0].items[0].price, 15000);
});

test("deux lignes du devis ne partagent pas un identifiant de produit de lot", () => {
  const s = lamps();
  const bad = {
    ...s,
    groups: [
      ...s.groups,
      { id: "g2", sectionId: "salon", section: "Salon", selected: "a60", items: [line("a60", 1)] },
    ],
  };
  assert.equal(quoteSchema.safeParse(bad).success, false);
});
