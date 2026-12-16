import { catalogueTitle } from "../app/domain/dimensions";
import test from "node:test";
import assert from "node:assert/strict";
import { tidy } from "../app/domain/typography";

test("une dimension ne se coupe pas en fin de ligne", () => {
  assert.equal(
    tidy("Élément de canapé Develius 119 × 150 cm"),
    "Élément de canapé Develius 119 × 150 cm",
  );
  assert.equal(tidy("Table d'appoint 03 Pawn Ø 35 cm"), "Table d'appoint 03 Pawn Ø 35 cm");
});
test("un titre sans dimension ne change pas", () => {
  assert.equal(tidy("Suspension Vertigo"), "Suspension Vertigo");
  assert.equal(tidy("Lot de 2 chaises"), "Lot de 2 chaises");
});

test("la carte sépare la taille finale sans rogner les références", () => {
  assert.deepEqual(catalogueTitle("Develius Mellow EV8H méridienne gauche 119 × 150 cm"), {
    name: "Develius Mellow EV8H méridienne gauche", size: "119 × 150 cm",
  });
  assert.deepEqual(catalogueTitle("Pawn 03 · Ø 35 cm"), { name: "Pawn 03", size: "Ø 35 cm" });
  assert.deepEqual(catalogueTitle("Standard SP 42 × 49 × 82 cm"), { name: "Standard SP", size: "42 × 49 × 82 cm" });
  for (const name of ["BR 80 x 120", "Table 80 x 120 cm extensible", "HAY 2026", "80 x 120 cm"]) {
    assert.deepEqual(catalogueTitle(name), { name, size: "" });
  }
});
