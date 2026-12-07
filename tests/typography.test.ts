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
