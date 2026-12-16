import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteWorkspace } from "../app/components/quote/QuoteWorkspace";
import {
  catalogueKeyDelta,
  catalogueWidthCookie,
  defaultCatalogueWidth,
  readCatalogueWidth,
} from "../app/domain/catalogue-width";

test("largeur du catalogue : lue dans le cookie, sinon largeur par défaut", () => {
  assert.equal(readCatalogueWidth("a=1; mikado-catalogue=640; b=2"), 640);
  assert.equal(readCatalogueWidth("mikado-catalogue=640"), 640);
  assert.equal(readCatalogueWidth(null), null);
  assert.equal(readCatalogueWidth("mikado-catalogue="), null);
  assert.equal(readCatalogueWidth("mikado-catalogue=120"), null);
  assert.equal(readCatalogueWidth("mikado-catalogue=640px"), null);
  assert.equal(readCatalogueWidth("autre-mikado-catalogue=640"), null);
});

test("largeur par défaut du catalogue : 33 % de la fenêtre, entre 340 et 640 px", () => {
  assert.equal(defaultCatalogueWidth(1001), 340);
  assert.equal(defaultCatalogueWidth(1440), 475.2);
  assert.equal(defaultCatalogueWidth(2560), 640);
});

test("le serveur rend les deux volets à la largeur mémorisée avec une séparation nommée", () => {
  const html = renderToStaticMarkup(
    createElement(QuoteWorkspace, {
      initialWidth: readCatalogueWidth("mikado-catalogue=612"),
      open: false,
      catalogue: "Mes produits",
      children: "Mon devis",
    }),
  );

  const separator = html.match(/<div [^>]+role="separator"[^>]*>/)?.[0] ?? "";

  assert.match(html, /flex-basis:612px[^>]*>.*Mes produits.*role="separator".*Mon devis/);
  assert.match(separator, /aria-label="Largeur du catalogue"/);
  assert.match(separator, /aria-orientation="vertical"/);
  assert.match(separator, /aria-disabled="true"/);
  assert.doesNotMatch(separator, /tabindex="0"/);
});

test("largeur du catalogue : cookie posé un an, effacé au double-clic", () => {
  assert.match(catalogueWidthCookie(640), /^mikado-catalogue=640; Path=\/app; SameSite=Lax; Max-Age=31536000$/);
  assert.match(catalogueWidthCookie(null), /Max-Age=0$/);
});

test("largeur du catalogue : flèches de 32 px et Maj de 128 px", () => {
  assert.equal(catalogueKeyDelta("ArrowLeft", false), -32);
  assert.equal(catalogueKeyDelta("ArrowRight", false), 32);
  assert.equal(catalogueKeyDelta("ArrowLeft", true), -128);
  assert.equal(catalogueKeyDelta("ArrowRight", true), 128);
  assert.equal(catalogueKeyDelta("Tab", false), 0);
});
