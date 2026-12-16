import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyQuote,
  fiscalTotals,
  lineSchema,
  quoteSchema,
  setChargeMode,
  type QuoteState,
} from "../app/domain/quote";
import { moodSchema, type BoardItem } from "../app/domain/moodboard-schema";

const asWritten = (state: unknown, before: Record<string, string>) =>
  JSON.parse(
    Object.entries(before).reduce(
      (json, [now, old]) => json.replaceAll(`"${now}"`, `"${old}"`),
      JSON.stringify(state),
    ),
  );

function quote(): QuoteState {
  const base = emptyQuote();
  base.schemaVersion = 2;
  return quoteSchema.parse({
    ...base,
    groups: [
      {
        id: "g1",
        section: "Salon",
        sectionId: "salon",
        selected: "a",
        syncQty: true,
        items: [
          lineSchema.parse({
            id: "a",
            name: "Chaise",
            qty: 2,
            discount: 0,
            vatRate: 21,
            price: Math.round(5000 / 1.21),
            sourcePrice: 5000,
            sourceIncludesTax: true,
            sourceVatRate: 21,
            fromShopGrossPrice: true,
          }),
        ],
      },
    ],
    extras: [
      {
        ...lineSchema.parse({
          id: "menuisier",
          name: "Menuisier",
          qty: 1,
          price: 1000,
          discount: 0,
          vatRate: 21,
        }),
        selected: true,
        chargePercent: 5,
        stashedFixedAmount: { price: 38000, qty: 2, discount: 10 },
      },
    ],
  });
}

test("devis enregistré avant le renommage des clés : même lecture, même total TVAC, même montant mis de côté", () => {
  const current = quote();
  const stored = quoteSchema.parse(
    asWritten(current, {
      fromShopGrossPrice: "exactGross",
      stashedFixedAmount: "fixed",
    }),
  );
  assert.deepEqual(stored, current);
  assert.equal(fiscalTotals(stored).gross, fiscalTotals(current).gross);
  const sansClef = quoteSchema.parse(
    asWritten(current, { fromShopGrossPrice: "clefPerdue" }),
  );
  assert.notEqual(fiscalTotals(sansClef).gross, fiscalTotals(stored).gross);
  const back = setChargeMode(stored, "menuisier", "fixed").extras.find(
    (e) => e.id === "menuisier",
  )!;
  assert.deepEqual([back.price, back.qty, back.discount], [38000, 2, 10]);
});

const swatch = (id: string): BoardItem => ({
  id,
  kind: "color",
  x: 0,
  y: 0,
  w: 0.1,
  h: 0.1,
  color: "#000000",
  label: "",
});

test("planche enregistrée avant le renommage des clés : même ordre de superposition", () => {
  const current = moodSchema.parse({
    boards: [
      {
        key: "salon",
        background: "#ffffff",
        itemsBackToFront: [swatch("a"), swatch("b")],
      },
    ],
  });
  const stored = moodSchema.parse(
    asWritten(current, { itemsBackToFront: "items" }),
  );
  assert.deepEqual(stored, current);
  assert.deepEqual(
    stored.boards[0].itemsBackToFront.map((i) => i.id),
    ["a", "b"],
  );
});
