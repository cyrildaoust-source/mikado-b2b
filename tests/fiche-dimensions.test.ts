import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { ProductDetails } from "../app/components/catalog/Specs";
import type { Spec } from "../app/domain/specs";

const formats = "1 tasse : Ø 9,5 × 15 cm ; 3 tasses : Ø 11 × 17,5 cm ; 6 tasses : Ø 12,5 × 20,5 cm ; Mocchina : Ø 14,5 × 23 cm";

function selection(title: string, sku = "") {
  const options = title.split(" / ").map((value, i) => ({ name: String(i), value }));
  return { title, sku, options };
}

function fiche(value: string, others: Spec[] = [], variant?: ReturnType<typeof selection>, vendor = "Marque") {
  const specs = [{ key: "custom.dimensions", label: "Dimensions", value }, ...others];
  return load(renderToStaticMarkup(createElement(ProductDetails, {
    vendor,
    variant,
    description: "",
    groups: [{ title: "Dimensions", specs }],
    keepQuote: (path) => path,
  })));
}

test("les quatre formats ont chacun leur ligne sous un seul titre Dimensions", () => {
  const $ = fiche(formats);
  assert.equal($("[aria-current]").length, 0);
  assert.equal($("details[open] summary").text(), "Dimensions");
  assert.equal($("body").text().match(/Dimensions/g)?.length, 1);
  assert.deepEqual($("dt").toArray().map((el) => $(el).text()), ["1 tasse", "3 tasses", "6 tasses", "Mocchina"]);
  assert.deepEqual($("dd").toArray().map((el) => $(el).text()), [
    "Ø 9,5 × 15 cm", "Ø 11 × 17,5 cm", "Ø 12,5 × 20,5 cm", "Ø 14,5 × 23 cm",
  ]);
});

test("seule la ligne du format choisi est courante, les quatre mesures restent comparables", () => {
  for (const [label, measure] of [
    ["1 tasse", "Ø 9,5 × 15 cm"],
    ["3 tasses", "Ø 11 × 17,5 cm"],
    ["6 tasses", "Ø 12,5 × 20,5 cm"],
  ]) {
    const $ = fiche(formats, [], selection(label));
    assert.equal($("dd").length, 4);
    const current = $('[aria-current="true"]');
    assert.equal(current.length, 1);
    assert.equal(current.find("dt").text(), label);
    assert.equal(current.find("dd").text().replace(/\s/g, " "), measure);
  }
});

test("l'ancien nom Mocchina ne vaut que pour la 9090/M d'Alessi", () => {
  const model = selection("10 tasses", "TEST-9090-M");
  const $ = fiche(formats, [], model, "Alessi");
  assert.equal($('[aria-current="true"] dt').text(), "Mocchina");
  assert.equal(fiche(formats, [], model)("[aria-current]").length, 0);
  assert.equal(fiche(formats, [], selection("10 tasses", "TEST-9090-10"), "Alessi")("[aria-current]").length, 0);
});

test("la finition complète prime, une capacité commune suffit si elle est sans ambiguïté", () => {
  const moka = fiche("1 tasse : 10 cm ; Noir/1 tasse : 12 cm ; Gris / 1 tasse : 14 cm", [], selection("Noir / 1 tasse"));
  assert.equal(moka('[aria-current="true"] dd').text(), "12 cm");
  const kettle = fiche("1 L : 20 cm ; 1,7 L : 29 cm", [], selection("Vert / 1,7 l"));
  assert.equal(kettle('[aria-current="true"] dd').text(), "29 cm");
  const table = fiche("80 × 80 cm : H 71 cm ; 80 × 120 cm : H 76 cm", [], selection("80x120 cm"));
  assert.equal(table('[aria-current="true"] dd').text(), "H 76 cm");
});

test("aucun choix par défaut en cas de doublon, de correspondances multiples ou partielles", () => {
  for (const value of [
    "13 tasses : 19 cm ; 6 tasses : 15 cm",
    "Noir : 12 cm ; 3 tasses : 13 cm",
    "3 tasses : 12 cm ; 3 tasses : 15 cm",
    "Noir / 3 tasses : 12 cm ; Noir / 3 tasses : 15 cm ; Noir : 17 cm",
  ]) {
    const $ = fiche(value, [], selection("Noir / 3 tasses"));
    assert.equal($("[aria-current]").length, 0);
  }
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
