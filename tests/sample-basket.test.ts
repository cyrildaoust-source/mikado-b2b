import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import Selection from "../app/routes/app.selection";
import {
  BASKET_MAX,
  basketAddResult,
  basketAdditions,
  parseBasketItem,
} from "../app/domain/sample-basket";

const item = (n: number) => ({
  variantId: `gid://shopify/ProductVariant/${n}`,
  productId: `gid://shopify/Product/${n}`,
  vendor: "Kvadrat",
  title: `Tissu ${n}`,
  finish: "",
  sku: "",
  image: "",
});

test("panier d'échantillons : une finition relue comme dans une demande", () => {
  assert.deepEqual(parseBasketItem({ ...item(1), image: "https://exemple.com/x.jpg" }), item(1));
  assert.equal(parseBasketItem({ variantId: "12", title: "x" }), null);
  assert.equal(parseBasketItem("n'importe quoi"), null);
});

test("panier d'échantillons : ajout, doublon, panier plein", () => {
  assert.equal(basketAddResult([], item(1)), "added");
  assert.equal(basketAddResult([item(1)], item(1)), "already");
  assert.equal(basketAddResult([item(1), item(2)], item(3), 2), "full");
  assert.equal(basketAddResult([], null), "invalid");
});

test("panier d'échantillons : la sélection du navigateur rejoint le panier sans doublon", () => {
  const add = basketAdditions([item(1)], [item(1), item(2), item(2), item(3)]);
  assert.deepEqual(
    add.map((i) => i.variantId),
    [item(2).variantId, item(3).variantId],
  );
});

test("panier d'échantillons : la reprise s'arrête au plafond", () => {
  const current = Array.from({ length: BASKET_MAX - 1 }, (_, i) => item(i));
  const add = basketAdditions(current, [item(100), item(101)]);
  assert.deepEqual(add.map((i) => i.variantId), [item(100).variantId]);
  assert.deepEqual(basketAdditions([...current, item(100)], [item(102)]), []);
});

test("Sélection rend le panier du compte dès le HTML, vide ou rempli", async () => {
  for (const items of [[], [item(4)]]) {
    const { query, dataRoutes } = createStaticHandler([{
      path: "/app/selection",
      Component: Selection,
      loader: () => ({ userId: 7, items, version: items.length ? "15" : "" }),
    }]);

    const context = await query(new Request("http://localhost/app/selection?devis=9"));

    assert.ok(!(context instanceof Response));

    const router = createStaticRouter(dataRoutes, context);
    const html = renderToStaticMarkup(createElement(StaticRouterProvider, { router, context, hydrate: false }));

    assert.doesNotMatch(html, /Chargement…/);

    if (items.length) {
      assert.match(html, /Tissu 4/);
      assert.match(html, /href="\/app\/catalogue\/4\?variante=4&amp;devis=9"/);
      assert.match(html, /Demander 1 échantillon/);
    } else {
      assert.match(html, /Aucun échantillon/);
      assert.doesNotMatch(html, /<form/);
    }
  }
});
