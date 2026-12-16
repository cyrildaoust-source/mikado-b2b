import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import Echantillons from "../app/routes/app.echantillons";
import { loader as legacy } from "../app/routes/app.selection";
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

test("un ancien lien vers la sélection garde son devis", async () => {
  const { query } = createStaticHandler([{ path: "/app/selection", loader: legacy }]);
  const response = await query(new Request("http://localhost/app/selection?devis=9"));
  assert.ok(response instanceof Response);
  assert.equal(response.headers.get("location"), "/app/echantillons?devis=9&onglet=selection");
});

test("Échantillons rend la sélection du compte dès le HTML, vide ou remplie", async () => {
  for (const items of [[], [item(4)]]) {
    const { query, dataRoutes } = createStaticHandler([{
      path: "/app/echantillons",
      Component: Echantillons,
      loader: () => ({
        admin: false, requests: [], inStore: [], query: "", after: "", catalogue: null,
        basket: { userId: 7, items, version: items.length ? "15" : "" },
      }),
    }]);

    const context = await query(new Request("http://localhost/app/echantillons?devis=9&onglet=selection"));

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
