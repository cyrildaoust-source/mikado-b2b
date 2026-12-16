import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyQuote,
  fiscalTotals,
  lineSchema,
  lineTotal,
  withShopGrossPrices,
  type QuoteState,
} from "../app/domain/quote";
import { proBilling, productSubtotal, publicMerchandise, viewPrice } from "../app/domain/pro";

const shopLine = (id: string, gross: number, qty = 1, discount = 0, fromShopGrossPrice = true) =>
  lineSchema.parse({
    id, name: id, qty, discount, vatRate: 21,
    price: Math.round(gross / 1.21),
    sourcePrice: gross, sourceIncludesTax: true, sourceVatRate: 21,
    variantId: `gid://shopify/ProductVariant/${id.length}`,
    fromShopGrossPrice,
  });

function quote(...items: QuoteState["groups"][number]["items"]) {
  const s = emptyQuote();
  s.schemaVersion = 2;
  s.groups = items.map((l, i) => ({
    id: `g${i}`, section: "Salon", sectionId: "s", selected: l.id, syncQty: true, items: [l],
  }));
  return s;
}

test("fiche : prix public et remise pro arrondis sur la ligne, hors livraison", () => {
  const pro = { discount: 12, className: "A", show: true };
  for (const qty of [1, 2, 3, 10000]) {
    for (const shopGross of [null, 5000, 5499, 5500]) {
      const line = shopGross === null
        ? lineSchema.parse({ id: "a", name: "a", qty, price: 1111, sourcePrice: 1111, discount: 0, vatRate: 21 })
        : shopLine("a", shopGross, qty);
      const variant = { price: line.price, taxable: true, shopGross };
      const s = quote(line);
      const { net, gross } = fiscalTotals(s);
      assert.equal(productSubtotal(variant, qty, "htva", pro)?.cents, net);
      assert.equal(productSubtotal(variant, qty, "tvac", pro)?.cents, gross);
      assert.equal(productSubtotal(variant, qty, "pro", pro)?.cents, proBilling(s, 12).merchandisePro);
      assert.equal(productSubtotal(variant, qty, "pro", null)?.cents, net);
      if (qty === 1) assert.equal(viewPrice(line.price, "tvac", null, gross).cents, gross);
    }
  }
});

test("fiche : aucun sous-total incertain", () => {
  const variant = { price: 1111, taxable: true, shopGross: null };
  const pending = { discount: null, className: null, show: true };
  assert.equal(productSubtotal(variant, 3, "pro", pending), null);
  assert.equal(productSubtotal({ ...variant, taxable: false }, 3, "tvac", null), null);
  assert.equal(productSubtotal({ ...variant, price: 0 }, 3, "htva", null), null);
  for (const qty of [0, 2.5, 10001]) assert.equal(productSubtotal(variant, qty, "htva", null), null);
});

test("TVAC exact : deux chaises à 50 € font 100,00 €, pas 99,99 €", () => {
  assert.equal(fiscalTotals(quote(shopLine("a", 5000, 2))).gross, 10000);
  assert.equal(fiscalTotals(quote(shopLine("a", 5500))).gross, 5500);
  for (let p = 100; p <= 500000; p += 100)
    for (const q of [1, 2, 3, 4])
      assert.equal(fiscalTotals(quote(shopLine("a", p, q))).gross, p * q, `${p / 100} € × ${q}`);
});

test("TVAC exact : même total et même TVA que le calcul Shopify du 27/11/2026", () => {
  // draftOrderCalculate sur la boutique : total 2 538,14 €, TVA 440,51 €.
  const f = fiscalTotals(
    quote(shopLine("a", 5000, 3), shopLine("bb", 5500), shopLine("ccc", 1000), shopLine("dddd", 124900, 2, 7)),
  );
  assert.equal(f.gross, 253814);
  assert.equal(f.tax, 44051);
  assert.equal(f.net, 253814 - 44051);
});

test("TVAC exact : révisions anciennes et prix modifiés gardent l'ancien calcul", () => {
  assert.equal(fiscalTotals(quote(shopLine("a", 5000, 2, 0, false))).gross, 9999);
  const changed = { ...shopLine("a", 5000), price: 4000 };
  assert.equal(lineTotal(changed), 4000);
  const s = withShopGrossPrices(quote(shopLine("a", 5000, 2, 0, false)));
  assert.equal(fiscalTotals(s).gross, 10000);
});

test("facture architecte : les lignes saisies à la main n'y entrent pas", () => {
  const custom = lineSchema.parse({ id: "x", name: "Meuble sur mesure", qty: 1, price: 500000, discount: 0, vatRate: 21 });
  const s = quote(shopLine("a", 121000), custom);
  assert.equal(publicMerchandise(s), 100000);
  const b = proBilling(s, 10);
  assert.equal(b.merchandisePublic, 100000);
  assert.equal(b.merchandisePro, 90000);
});
