import test from "node:test";
import assert from "node:assert/strict";
import { errorText, fieldOf } from "../app/domain/fields";
import { readBilling } from "../app/domain/billing";
import { keysOf } from "../app/domain/one-of";

test("fieldOf et errorText lisent une valeur inconnue sans planter", () => {
  assert.equal(fieldOf(null, "a"), undefined);
  assert.equal(fieldOf({ a: 1 }, "a"), 1);
  assert.equal(errorText(Object.assign(new Error("x"), { code: "P2002" }), "code"), "P2002");
  assert.equal(errorText({ code: 42 }, "code"), "");
  assert.equal(errorText(new TypeError("y"), "name"), "TypeError");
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
