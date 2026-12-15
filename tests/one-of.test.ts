import test from "node:test";
import assert from "node:assert/strict";
import { isKeyOf, isOneOf } from "../app/domain/one-of";
import { canMoveVisit } from "../app/domain/showroom";
import { readChoices } from "../app/domain/proposal";

test("isOneOf ne reconnaît que les valeurs de la liste", () => {
  const kinds = ["a", "b"] as const;
  assert.equal(isOneOf(kinds, "a"), true);
  assert.equal(isOneOf(kinds, "c"), false);
  assert.equal(isOneOf(kinds, null), false);
  assert.equal(isOneOf([240, 800] as const, 800), true);
  assert.equal(isOneOf([240, 800] as const, "800"), false);
});

test("isKeyOf refuse les clés héritées", () => {
  const types = { pdf: 1, png: 2 };
  assert.equal(isKeyOf(types, "pdf"), true);
  assert.equal(isKeyOf(types, "toString"), false);
  assert.equal(isKeyOf(types, null), false);
});

test("canMoveVisit ignore un statut de départ hérité de Object", () => {
  assert.equal(canMoveVisit("requested", "confirmed"), true);
  assert.equal(canMoveVisit("toString", "confirmed"), false);
});

test("readChoices relit les choix enregistrés et complète les champs absents", () => {
  assert.deepEqual(readChoices('{"groups":{"g1":"i2"},"options":{"o1":true}}'), {
    groups: { g1: "i2" },
    options: { o1: true },
  });
  assert.deepEqual(readChoices("{}"), { groups: {}, options: {} });
  assert.throws(() => readChoices('{"options":{"o1":"oui"}}'));
});
