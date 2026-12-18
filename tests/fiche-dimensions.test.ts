import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { ProductDetails } from "../app/components/catalog/Specs";
import type { Spec } from "../app/domain/specs";

function fiche(value: string, others: Spec[] = []) {
  const specs = [{ key: "custom.dimensions", label: "Dimensions", value }, ...others];
  return load(renderToStaticMarkup(createElement(ProductDetails, {
    vendor: "Marque",
    description: "",
    groups: [{ title: "Dimensions", specs }],
    keepQuote: (path) => path,
  })));
}

test("les quatre formats ont chacun leur ligne sous un seul titre Dimensions", () => {
  const $ = fiche("1 tasse : Ø 9,5 × 15 cm ; 3 tasses : Ø 11 × 17,5 cm ; 6 tasses : Ø 12,5 × 20,5 cm ; Mocchina : Ø 14,5 × 23 cm");
  assert.equal($("details[open] summary").text(), "Dimensions");
  assert.equal($("body").text().match(/Dimensions/g)?.length, 1);
  assert.deepEqual($("dt").toArray().map((el) => $(el).text()), ["1 tasse", "3 tasses", "6 tasses", "Mocchina"]);
  assert.deepEqual($("dd").toArray().map((el) => $(el).text()), [
    "Ø 9,5 × 15 cm", "Ø 11 × 17,5 cm", "Ø 12,5 × 20,5 cm", "Ø 14,5 × 23 cm",
  ]);
});

test("lignes avec finitions et mesures indépendantes dans le même volet", () => {
  const $ = fiche("Gris / 1 tasse : 10 × 12 cm\nNoir / 1 tasse : 11 × 13 cm", [
    { key: "custom.weight_kg", label: "Poids", value: "1,5 kg" },
    { key: "custom.additional_dimensions", label: "Autres dimensions", value: "Câble 120 cm" },
  ]);
  assert.deepEqual($("dt").toArray().map((el) => $(el).text()),
    ["Gris / 1 tasse", "Noir / 1 tasse", "Poids", "Autres dimensions"]);
  assert.match($("body").text(), /1,5\skg/);
  assert.match($("body").text(), /Câble 120\scm/);
});

test("une mesure simple et une note libre restent entières, sans inventer de format", () => {
  for (const value of ["Ø 22 × 22,5 cm", "Petit : Ø 22 cm ; hauteur selon montage", "Largeur : variable ; réglable : oui"]) {
    const $ = fiche(value);
    assert.equal($("dt").length, 0);
    assert.equal($("details").text().replace(/\s/g, " "), "Dimensions" + value);
  }
});
