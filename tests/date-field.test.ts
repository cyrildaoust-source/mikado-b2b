import test from "node:test";
import assert from "node:assert/strict";
import { isoDay, monthGrid, parseDay } from "../app/components/DateField";

test("calendrier : lit et écrit une date AAAA-MM-JJ", () => {
  assert.equal(isoDay(parseDay("2027-01-15")!), "2027-01-15");
  assert.equal(parseDay("2027-02-30"), null);
  assert.equal(parseDay(""), null);
});

test("calendrier : semaines complètes, lundi en tête", () => {
  const days = monthGrid(2026, 11); // décembre 2026 commence un mardi
  assert.equal(isoDay(days[0]), "2026-11-30");
  assert.equal(days.length % 7, 0);
  assert.equal(isoDay(days[days.length - 1]), "2027-01-03");
  assert.ok(monthGrid(2027, 7).length <= 42); // août 2027
});
