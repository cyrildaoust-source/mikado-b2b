import assert from "node:assert/strict";
import { test } from "node:test";
import { orderCards } from "../app/domain/catalog-order";
import { catalogSearch, mergeCatalogPage, parseCatalogQuery } from "../app/domain/catalog-query";

test("les nouvelles pages complètent la grille ou remplacent un classement périmé", () => {
  const [a, b, c, d] = ["A", "B", "C", "D"].map((id) => ({ id }));
  const initial = [a, b];
  assert.deepEqual(mergeCatalogPage(initial, { items: [b, c], restart: false }), [a, b, c]);
  const fresh = mergeCatalogPage(initial, { items: [c, a], restart: true });
  assert.deepEqual(mergeCatalogPage(fresh, { items: [b, d], restart: false }), [c, a, b, d]);
  assert.deepEqual(initial, [a, b]);
});

test("les quatre tris gardent le modèle et la recherche dans l'adresse", () => {
  for (const sort of ["prix-asc", "prix-desc", "delai", "finitions"] as const) {
    const params = catalogSearch({ sort, q: "chaise", model: "SP", after: "abc" });
    const filters = parseCatalogQuery(params);
    assert.equal(filters.sort, sort);
    assert.equal(catalogSearch(filters).toString(), params.toString());
  }
  assert.equal(parseCatalogQuery(new URLSearchParams("tri=absent")).sort, "");
});

test("tri stable des produits, délais inconnus en dernier et pertinence réversible", () => {
  const cards = [
    { minPrice: 3, leadTime: null, variants: 3 },
    { minPrice: 1, leadTime: "Délai marque : 2 semaines", variants: 2 },
    { minPrice: 2, leadTime: "3-5 jours ouvrés", variants: 6 },
    { minPrice: 4, leadTime: "sur demande", variants: 2 },
  ];
  const prices = (sort: Parameters<typeof orderCards>[1]) => orderCards(cards, sort).map((c) => c.minPrice);
  assert.deepEqual(prices("prix-asc"), [1, 2, 3, 4]);
  assert.deepEqual(prices("prix-desc"), [4, 3, 2, 1]);
  assert.deepEqual(prices("delai"), [2, 1, 3, 4]);
  assert.deepEqual(prices("finitions"), [2, 3, 1, 4]);
  assert.deepEqual(prices(""), [3, 1, 2, 4]);
});

test("un prix inconnu vient en dernier dans les deux sens, même à côté d’un article gratuit", () => {
  const cards = [NaN, 0, 250, 10].map((minPrice) => ({ minPrice, variants: 1, leadTime: null }));
  assert.deepEqual(orderCards(cards, "prix-desc").map((p) => p.minPrice), [250, 10, 0, NaN]);
  assert.deepEqual(orderCards(cards, "prix-asc").map((p) => p.minPrice), [0, 10, 250, NaN]);
});
