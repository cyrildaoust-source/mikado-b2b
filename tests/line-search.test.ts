import test from "node:test";
import assert from "node:assert/strict";
import { emptyQuote, lineSchema, type QuoteState } from "../app/domain/quote";
import { lineHits, lineSearchText, mergeHits } from "../app/domain/line-search";

const l = (id: string, name: string, sku: string, vendor = "Maison Exemple") =>
  lineSchema.parse({ id, name, sku, vendor, qty: 1, price: 1000, discount: 0, vatRate: 21 });

function state(sku: string): QuoteState {
  const s = emptyQuote();
  s.groups = [
    { id: "g", section: "Séjour", sectionId: "s", selected: "a", syncQty: true, items: [l("a", "Fauteuil Dune - Bouclé", sku), l("b", "Fauteuil Dune - Lin", "DUNE-LIN")] },
  ];
  return s;
}

test("recherche dans les lignes : référence, marque ou modèle, sans accents ni casse", () => {
  assert.deepEqual(lineHits(state("DUNE-BOU"), "dune-bou", "brouillon").map((h) => h.sku), ["DUNE-BOU"]);
  assert.equal(lineHits(state("X"), "bouclé", "R1").length, 1);
  assert.equal(lineHits(state("X"), "boucle", "R1").length, 1);
  assert.equal(lineHits(state("X"), "maison exemple", "R1").length, 2);
  assert.equal(lineHits(state("X"), "d", "R1").length, 0);
});

test("recherche : la même ligne dans le brouillon et deux révisions, réunie", () => {
  const m = mergeHits([
    lineHits(state("DUNE-BOU"), "DUNE-BOU", "brouillon"),
    lineHits(state("DUNE-BOU"), "DUNE-BOU", "R2"),
    lineHits(state("DUNE-BOU"), "DUNE-BOU", "R1"),
  ]);
  assert.deepEqual(m.hits, [{ piece: "Séjour", name: "Fauteuil Dune - Bouclé", sku: "DUNE-BOU", versions: ["brouillon", "R2", "R1"] }]);
  assert.equal(m.more, 0);
});

test("colonne de recherche : champs de ligne seulement", () => {
  const s = state("A.B+(1)");
  const { parts: _, ...base } = s.groups[0].items[0];
  s.groups[0].items[0].parts = [{ ...base, id: "p", sku: "PIED-9", name: "Pied" }];
  const txt = lineSearchText(s);
  assert.deepEqual(txt.split("\n").sort(), [
    "A.B+(1)",
    "DUNE-LIN",
    "Fauteuil Dune - Bouclé",
    "Fauteuil Dune - Lin",
    "Maison Exemple",
    "PIED-9",
    "Pied",
  ]);
  assert.equal(lineSearchText(JSON.stringify(s)), txt);
  assert.equal(lineSearchText('{"groups": ['), "");
});
