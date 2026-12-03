import test from "node:test";
import assert from "node:assert/strict";
import { parseVat } from "../app/domain/vat";

test("TVA belge : clé de contrôle et écritures courantes", () => {
  assert.equal(parseVat("BE0417497106")?.display, "BE0417497106");
  assert.equal(parseVat("be 0417.497.106")?.display, "BE0417497106");
  assert.equal(parseVat("0417497106")?.display, "BE0417497106");
  assert.equal(parseVat("417497106")?.display, "BE0417497106");
  assert.equal(parseVat("BE0417497107"), null);
  assert.equal(parseVat("BE2417497106"), null);
  assert.equal(parseVat(""), null);
});

test("TVA d'un autre pays européen : forme seule, le registre tranche", () => {
  assert.deepEqual(parseVat("FR40303265045"), {
    country: "FR",
    number: "40303265045",
    display: "FR40303265045",
  });
  assert.equal(parseVat("US123456789"), null);
});
