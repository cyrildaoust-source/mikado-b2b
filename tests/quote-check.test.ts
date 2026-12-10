import test from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, lineSchema, lineTotal, totals, type QuoteState } from "../app/domain/quote";
import { applyCheck, checkQuote, checkSummary, type Snapshot } from "../app/domain/quote-check";

/** Ligne du catalogue Shopify (prix TVAC) telle que l'outil la crée. */
const shopLine = (n: number, gross: number, qty = 1, discount = 0) =>
  lineSchema.parse({
    id: `l${n}`,
    name: `Produit ${n}`,
    qty,
    discount,
    vatRate: 21,
    price: Math.round(gross / 1.21),
    sourcePrice: gross,
    sourceIncludesTax: true,
    sourceVatRate: 21,
    variantId: `gid://shopify/ProductVariant/${n}`,
    exactGross: true,
  });
const fresh = (gross: number) => ({ sourcePrice: gross, sourceIncludesTax: true, sourceVatRate: 21 });
const vid = (n: number) => `gid://shopify/ProductVariant/${n}`;

function quote(...groups: QuoteState["groups"][number]["items"][]): QuoteState {
  const s = emptyQuote();
  s.schemaVersion = 2;
  s.taxPolicy = "BE21";
  s.groups = groups.map((items, i) => ({
    id: `g${i}`,
    section: i ? "Chambre" : "Salon",
    sectionId: i ? "s2" : "s1",
    selected: items[0].id,
    syncQty: false,
    items,
  }));
  return s;
}

test("vérification : à jour, prix modifié et article retiré, avec l'effet sur le total", () => {
  // Six chaises à 1 210 € TVAC (1 000 € HTVA), une table, une lampe retirée.
  const s = quote([shopLine(1, 121000, 6)], [shopLine(2, 242000)], [shopLine(3, 60500)]);
  const snap: Snapshot = { [vid(1)]: fresh(127050), [vid(2)]: fresh(242000), [vid(3)]: null };
  const c = checkQuote(s, snap);
  assert.deepEqual(c.counts, { ok: 1, price: 1, gone: 1 });
  const chair = c.items.find((i) => i.id === "l1")!;
  assert.equal(chair.before, 100000);
  assert.equal(chair.after, 105000);
  // 6 × 50 € HTVA de plus.
  assert.equal(chair.delta, 30000);
  assert.equal(c.impact, 30000);
  assert.equal(c.items.find((i) => i.id === "l3")!.room, "Chambre");
  assert.equal(checkSummary(c), "1 prix a changé et 1 article n’est plus au catalogue");
});

test("vérification : appliquer reprend le prix du catalogue, TVAC exact compris", () => {
  const s = quote([shopLine(1, 5000, 2)]);
  const next = applyCheck(s, { [vid(1)]: fresh(5500) }, {});
  const l = next.groups[0].items[0];
  assert.equal(l.sourcePrice, 5500);
  assert.equal(l.price, Math.round(5500 / 1.21));
  // Deux à 55 € TVAC : 110,00 € TVAC, la TVA comprise ôtée.
  assert.equal(lineTotal(l), 11000 - Math.round((11000 * 21) / 121));
  assert.deepEqual(checkQuote(next, { [vid(1)]: fresh(5500) }).counts, { ok: 1, price: 0, gone: 0 });
});

test("vérification : garder le prix client compense la hausse par une remise", () => {
  const s = quote([shopLine(1, 121000, 6, 5)]);
  const snap = { [vid(1)]: fresh(133100) };
  const c = checkQuote(s, snap);
  const item = c.items[0];
  assert.ok(item.canAbsorb);
  const next = applyCheck(s, snap, { l1: "absorb" });
  const l = next.groups[0].items[0];
  assert.equal(l.sourcePrice, 133100);
  assert.equal(l.discount, item.absorbDiscount);
  // Le total de la ligne reste à un centime près, jamais au-dessus.
  const before = totals(s).total, after = totals(next).total;
  assert.ok(after <= before && before - after <= 100, `${before} → ${after}`);
  // Une baisse ne se « garde » pas : elle profite au client.
  assert.equal(checkQuote(s, { [vid(1)]: fresh(110000) }).items[0].canAbsorb, false);
});

test("vérification : retirer un article qui n'est plus au catalogue", () => {
  const s = quote([shopLine(1, 121000)], [shopLine(2, 60500)]);
  const next = applyCheck(s, { [vid(1)]: fresh(121000), [vid(2)]: null }, { l2: "remove" });
  assert.equal(next.groups.length, 1);
  assert.equal(next.groups[0].items[0].id, "l1");
  // Sans choix, l'article reste : la préparation du PDF le refusera.
  assert.equal(applyCheck(s, { [vid(2)]: null }, {}).groups.length, 2);
});

test("vérification : une alternative non retenue est signalée, hors total", () => {
  const s = quote([shopLine(1, 121000), shopLine(2, 145200)]);
  const c = checkQuote(s, { [vid(1)]: fresh(121000), [vid(2)]: fresh(151250) });
  const alt = c.items.find((i) => i.id === "l2")!;
  assert.equal(alt.status, "price");
  assert.equal(alt.role, "alternative");
  assert.equal(alt.counted, false);
  assert.equal(c.impact, 0);
});

test("vérification : lot, prix saisi à la main et ligne libre", () => {
  const lot = lineSchema.parse({
    id: "lot",
    name: "Salle à manger",
    qty: 1,
    discount: 0,
    price: 0,
    vatRate: 21,
    parts: [shopLine(1, 121000, 4), shopLine(2, 242000)],
  });
  const manual = { ...shopLine(3, 60500), price: 40000 };
  const free = lineSchema.parse({ id: "free", name: "Pose", qty: 1, discount: 0, price: 30000, vatRate: 21 });
  const s = quote([lot], [manual], [free]);
  const snap = { [vid(1)]: fresh(127050), [vid(2)]: fresh(242000), [vid(3)]: fresh(72600) };
  const c = checkQuote(s, snap);
  // La ligne libre n'est pas jugée ; le produit du lot porte le nom du lot.
  assert.equal(c.items.length, 3);
  assert.equal(c.items.find((i) => i.id === "l1")!.lot, "Salle à manger");
  assert.equal(c.items.find((i) => i.id === "l1")!.canAbsorb, false);
  // Prix négocié par Mikado Deco : il reste, seul le prix source suit.
  const m = c.items.find((i) => i.id === "l3")!;
  assert.ok(m.manual);
  assert.equal(m.delta, 0);
  const next = applyCheck(s, snap, {});
  assert.equal(next.groups[1].items[0].price, 40000);
  assert.equal(next.groups[1].items[0].sourcePrice, 72600);
  // Le lot refait sa somme : 4 × 50 € HTVA de plus.
  assert.equal(totals(next).total - totals(s).total, 4 * (Math.round(127050 / 1.21) - Math.round(121000 / 1.21)));
});

test("vérification : un article ajouté depuis la lecture n'est pas jugé", () => {
  const s = quote([shopLine(1, 121000)], [shopLine(9, 5000)]);
  const c = checkQuote(s, { [vid(1)]: fresh(121000) });
  assert.equal(c.items.length, 1);
  assert.deepEqual(c.counts, { ok: 1, price: 0, gone: 0 });
});
