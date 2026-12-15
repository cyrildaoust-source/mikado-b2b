import test from "node:test";
import assert from "node:assert/strict";
import { EMPTY_BRAND_DATA, parseBrandData } from "../app/domain/brand-data";

// Métachamps de boutique publiés par l'importateur (tools/outil_pro_references.py).
test("données de marque : valeurs de l'importateur lues telles quelles", () => {
  const d = parseBrandData({
    leadTimes: JSON.stringify({
      version: 1,
      brands: { Vitra: { usual: "2-3 semaines" }, Fermob: { usual: "3-5 semaines", sourced: true }, Tiptoe: { sourced: true } },
    }),
    hay: JSON.stringify({ version: 1, samples: [["AB730-B326", "ABS recyclé", "Azure blue", 1], ["AB731-A586", "Frêne", "Black"]] }),
    vitra: JSON.stringify({ version: 1, materials: [["Volo", "08 gris vert", "909829/23057962"]] }),
    fermob: JSON.stringify({ version: 1, colours: [["Pesto", "metal/D3-pesto-carre-220x220px.jpg"]] }),
    kvadrat: JSON.stringify({
      version: 1,
      pages: { divina: ["1200-divina-3", "1078-divina"] },
      products: [{ number: "1000", name: "Hallingdal 65" }],
    }),
  });
  assert.deepEqual(d.usualLeadTimes, { Vitra: "2-3 semaines", Fermob: "3-5 semaines" });
  assert.deepEqual([...d.sourcedLeadTimes].sort(), ["Fermob", "Tiptoe"]);
  assert.deepEqual(d.haySamples, [["AB730-B326", "ABS recyclé", "Azure blue", 1], ["AB731-A586", "Frêne", "Black"]]);
  assert.equal(d.vitraMaterials.length, 1);
  assert.equal(d.fermobColours.length, 1);
  assert.deepEqual(d.kvadratPages, { divina: ["1200-divina-3", "1078-divina"] });
  assert.deepEqual(d.kvadratProducts, [{ number: "1000", name: "Hallingdal 65" }]);
});

test("données de marque : absentes, illisibles ou d'une autre version, vides ; ligne fausse écartée seule", () => {
  assert.deepEqual(parseBrandData({}), EMPTY_BRAND_DATA);
  assert.deepEqual(parseBrandData({ hay: "pas du json", vitra: JSON.stringify({ version: 2, materials: [] }) }), EMPTY_BRAND_DATA);
  const d = parseBrandData({
    vitra: JSON.stringify({ version: 1, materials: [["Volo", "08 gris vert", "909829/23057962"], ["Volo", "x", "https://ailleurs.example/a.jpg"]] }),
    fermob: JSON.stringify({ version: 1, colours: [["Pesto", "../../etc/passwd"]] }),
    kvadrat: JSON.stringify({ version: 1, pages: { atlas: ["https://ailleurs.example"] }, products: [{ number: "abc", name: "X" }] }),
  });
  assert.equal(d.vitraMaterials.length, 1);
  assert.deepEqual(d.fermobColours, []);
  assert.deepEqual(d.kvadratPages, {});
  assert.deepEqual(d.kvadratProducts, []);
});
