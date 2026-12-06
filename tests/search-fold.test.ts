import test from "node:test";
import assert from "node:assert/strict";
import { closest, fold, matches } from "../app/domain/search-fold";

test("recherche de marque : ø, œ, accents et esperluette", () => {
  assert.ok(matches("Carl Hansen & Søn", "Carl Hansen & Son"));
  assert.ok(matches("Carl Hansen & Søn", "carl hansen son"));
  assert.ok(matches("Carl Hansen & Søn", "Carl Hansen and Son"));
  assert.ok(matches("Fritz Hansen", "fritz"));
  assert.ok(matches("Œuvre Studio", "oeuvre"));
  assert.ok(matches("Élitis", "elitis"));
  assert.ok(!matches("Vitra", "hay"));
  assert.equal(fold("Muuto  /  Gubi"), "muuto gubi");
});

test("recherche de marque : suggestion proche, rien si trop loin", () => {
  const names = ["Carl Hansen & Søn", "Vitra", "Kvadrat", "Dedar"];
  assert.equal(closest(names, "Kvadart"), "Kvadrat");
  assert.equal(closest(names, "carl hanssen"), "Carl Hansen & Søn");
  assert.equal(closest(names, "zzzz"), null);
  assert.equal(closest(names, "vi"), null);
});
