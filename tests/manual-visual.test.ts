import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { ManualVisual } from "../app/components/quote/ManualVisual";

function render(line: ComponentProps<typeof ManualVisual>["line"]) {
  return renderToStaticMarkup(createElement(ManualVisual, { line, className: "product-thumb" }));
}

test("sans photo, la teinte produit une pastille autonome avec sa référence", () => {
  const html = render({ manualRef: "Bleu & gris", manualColor: "#4A607D" });

  assert.match(html, /class="product-thumb"/);
  assert.match(html, /alt="Bleu &amp; gris"/);
  assert.match(html, /src="data:image\/svg\+xml,/);
  assert.match(decodeURIComponent(html), /fill="#4A607D"/);
});

test("la photo du devis passe avant la teinte, qui réapparaît si on retire la photo", async () => {
  const jpeg = await sharp({ create: { width: 10, height: 5, channels: 3, background: "#4A607D" } })
    .jpeg().toBuffer();

  const manualPhoto = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  const manualColor = "#4A607D";
  const html = render({ manualPhoto, manualColor });

  assert.ok(html.includes(manualPhoto));
  assert.doesNotMatch(html, /svg/);
  assert.equal(render({ manualPhoto: undefined, manualColor }), render({ manualColor }));
});

test("aucune requête externe ni image cassée en l’absence de visuel valide", () => {
  assert.equal(render({ manualRef: "Jaune citron" }), "");
  assert.equal(render({ manualPhoto: "https://example.org/photo.jpg" }), "");
  assert.equal(render({ manualColor: 'red"/><script/>' }), "");
  assert.equal(render({ manualPhoto: "data:image/svg+xml,<svg/>" }), "");
});
