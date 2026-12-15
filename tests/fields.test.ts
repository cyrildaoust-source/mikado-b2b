import test from "node:test";
import assert from "node:assert/strict";
import { errorFields } from "../app/domain/fields";
import { readBilling } from "../app/domain/billing";
import { keysOf } from "../app/domain/one-of";

test("errorFields lit une erreur inconnue sans planter", () => {
  assert.equal(errorFields(null).code, "");
  assert.equal(errorFields(Object.assign(new Error("x"), { code: "P2002" })).code, "P2002");
  assert.equal(errorFields({ code: 42 }).code, "");
  assert.equal(errorFields(new TypeError("y")).name, "TypeError");
  assert.equal(errorFields(new Error("z")).message, "z");
});

test("readBilling garde les champs inconnus et refuse un montant illisible", () => {
  const b = readBilling('{"kind":"architect","net":1000,"extra":"gardé"}');
  assert.deepEqual(b, { kind: "architect", net: 1000, extra: "gardé" });
  assert.ok(Number.isNaN(readBilling('{"kind":"architect"}')?.net));
  assert.equal(readBilling('{"net":10}'), null);
  assert.equal(readBilling("{oups"), null);
  assert.equal(readBilling(null), null);
});

test("keysOf rend les clés propres", () => {
  assert.deepEqual(keysOf({ a: 1, b: 2 }), ["a", "b"]);
});
