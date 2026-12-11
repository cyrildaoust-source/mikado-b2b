import test from "node:test";
import assert from "node:assert/strict";
import {
  canCancelVisit,
  canMoveVisit,
  parseMoment,
  parsePeople,
  parseTime,
  parseVisitDay,
  readVisitItems,
  visitNumber,
} from "../app/domain/showroom";

test("visite : jour à partir de demain, dans les trois mois", () => {
  const now = new Date("2026-12-11T10:00:00Z");
  assert.equal(parseVisitDay("2026-12-11", now), null, "pas aujourd'hui");
  assert.equal(parseVisitDay("2026-12-12", now)?.toISOString(), "2026-12-12T12:00:00.000Z");
  assert.equal(parseVisitDay("2027-03-11", now)?.toISOString(), "2027-03-11T12:00:00.000Z");
  assert.equal(parseVisitDay("2027-03-12", now), null, "plus de 90 jours");
  assert.equal(parseVisitDay("2026-02-30", now), null, "jour qui n'existe pas");
  assert.equal(parseVisitDay("demain", now), null);
});

test("visite : heure, moment, personnes, numéro", () => {
  assert.equal(parseTime("14:30"), "14 h 30");
  assert.equal(parseTime("9:00"), "9 h 00");
  assert.equal(parseTime("10h"), "10 h 00");
  assert.equal(parseTime("25:00"), null);
  assert.equal(parseTime(""), null);
  assert.equal(parseMoment("apres-midi"), "apres-midi");
  assert.equal(parseMoment("soir"), "matin");
  assert.equal(parsePeople("4"), 4);
  assert.equal(parsePeople("50"), 10);
  assert.equal(parsePeople("x"), 2);
  assert.equal(visitNumber(7), "VIS-0007");
});

test("visite : Mikado Deco confirme ou propose un autre jour, puis note la visite", () => {
  assert.ok(canMoveVisit("requested", "confirmed"));
  assert.ok(canMoveVisit("requested", "declined"));
  assert.ok(canMoveVisit("confirmed", "done"));
  assert.ok(!canMoveVisit("requested", "done"));
  assert.ok(!canMoveVisit("done", "confirmed"));
  assert.ok(!canMoveVisit("inconnu", "done"));
  assert.ok(canCancelVisit("confirmed"));
  assert.ok(!canCancelVisit("done"));
});

test("visite : produits figés illisibles, liste vide", () => {
  assert.deepEqual(readVisitItems("pas du json"), []);
  assert.deepEqual(readVisitItems('{"a":1}'), []);
  assert.equal(readVisitItems('[{"title":"Wave"}]').length, 1);
});
