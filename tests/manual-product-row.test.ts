import assert from "node:assert/strict";
import test from "node:test";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductRow } from "../app/components/quote/ProductRow";
import { quoteLineSchema, type Line } from "../app/domain/quote";

function row(values: Partial<Line> = {}) {
  const line = quoteLineSchema.parse({
    id: "p", name: "Peinture et pose murs", detail: "Préparation et deux couches.",
    qty: 1, discount: 0, price: 25000, ...values,
  });

  return load(renderToStaticMarkup(createElement(ProductRow, {
    line, selected: false, onChange() {}, onRemove() {}, onEdit() {}, onInfo() {},
  })));
}

test("une ligne libre regroupe désignation et description, avec un pictogramme en l’absence de visuel", () => {
  const $ = row();
  assert.equal($(".product-name .product-name-button").text(), "Peinture et pose murs");
  assert.equal($(".product-name .product-details").text().includes("Préparation et deux couches."), true);
  assert.equal($(".product-thumb-button .manual-icon").length, 1);
  assert.equal($(".line-amount").length, 1);
  const color = row({ manualColor: "#213355", manualRef: "Bleu nuit" });
  assert.equal(color(".manual-icon").length, 0);
  assert.equal(color(".product-thumb-button img").attr("alt"), "Bleu nuit");
});

test("un poste en attente ouvre sa fiche sans présenter un montant nul comme un tarif", () => {
  const $ = row({ pendingQuote: true });
  assert.match($("button.pending-quote:enabled").text(), /Devis en attente/);
  assert.equal($(".line-amount, .line-fixed-price, input").length, 0);
  assert.equal($(".product-name .product-details").length, 1);
  assert.equal(row({ price: 0 })(".line-amount").length, 1);
});

test("un produit catalogue sans image garde sa fiche et sa référence", () => {
  const $ = row({ variantId: "gid://shopify/ProductVariant/12", sku: "REF-12" });
  assert.equal($(".manual-icon, .product-details").length, 0);
  assert.equal($(".product-name .muted").text(), "REF-12");
  assert.equal($(".product-name-button").attr("title"), "Voir la fiche du produit");
});
