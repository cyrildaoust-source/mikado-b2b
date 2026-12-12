import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, fiscalTotals, franchiseView, quoteSchema } from "../app/domain/quote";
import { clientQuote, fromClientQuote } from "../app/domain/client-quote";
import { projectMargin } from "../app/domain/margin";

// Audit architecte du 12/12/2026 : un bureau en franchise de TVA ne facture pas
// de TVA. Son client paie le prix TVAC habituel, sans TVA séparée.
const line = (price: number, qty = 1) => ({
  id: `l${price}`,
  name: "Table",
  sku: "SER-1",
  qty,
  price,
  discount: 0,
  vatRate: 21,
  taxable: true,
  sourcePrice: Math.round(price * 1.21),
  sourceIncludesTax: true,
  sourceVatRate: 21,
  exactGross: true,
});

function quote(franchise: boolean) {
  const base = emptyQuote();
  return quoteSchema.parse({
    ...base,
    schemaVersion: 2,
    taxPolicy: "BE21",
    project: "Salon",
    client: "Client",
    vatFranchise: franchise,
    groups: [{ id: "g1", section: "Salon", selected: "l32000", items: [line(32000, 2)] }],
    extras: [],
  });
}

test("franchise : total au client = TVAC habituel, sans ligne de TVA", () => {
  const normal = fiscalTotals(quote(false));
  const fr = fiscalTotals(quote(true));
  assert.equal(normal.tax > 0, true);
  assert.equal(fr.tax, 0);
  assert.deepEqual(fr.taxLines, []);
  assert.equal(fr.gross, normal.gross);
  assert.equal(fr.net, fr.gross);
});

test("franchise : la vue d'affichage ne touche pas l'état enregistré", () => {
  const s = quote(true);
  const v = franchiseView(s);
  assert.equal(s.groups[0].items[0].price, 32000);
  assert.equal(v.groups[0].items[0].price, 38720);
  assert.equal(v.groups[0].items[0].vatRate, 0);
  const plain = quote(false);
  assert.equal(franchiseView(plain), plain);
});

test("franchise : la marge compare le TVAC encaissé au prix pro TVAC", () => {
  const m = projectMargin(quote(true), 10);
  // 2 × 387,20 € encaissés ; 2 × 288 € pro + 21 % payés à Mikado Deco.
  assert.equal(m.sale, 77440);
  assert.equal(m.cost, Math.round(57600 * 1.21));
});

test("page client : franchise et client professionnel passent, pas le numéro du client", () => {
  const s = quoteSchema.parse({ ...quote(true), customerVat: "BE0123456749" });
  const c = clientQuote(s);
  assert.equal(c.vatFranchise, true);
  assert.equal(c.proClient, true);
  assert.equal(JSON.stringify(c).includes("BE0123456749"), false);
  assert.equal(fromClientQuote(c).vatFranchise, true);
});

test("franchise : Shopify et la facture comptent la TVA belge (mikadoTotals)", async () => {
  const { mikadoTotals } = await import("../app/domain/quote");
  const { billingMilestones } = await import("../app/domain/billing");
  const fr = quote(true);
  const m = mikadoTotals(fr);
  assert.deepEqual(m, fiscalTotals(quote(false)));
  assert.equal(m.tax > 0, true);
  // La ventilation par jalon reste possible, TVA comprise.
  const ms = billingMilestones({ ...fr, payment: "deposit", depositPercent: 30, vatFranchise: false });
  assert.equal(ms.length, 2);
  assert.equal(ms.reduce((n, x) => n + x.amount, 0), m.gross);
  assert.equal(ms.reduce((n, x) => n + x.tax, 0), m.tax);
});
