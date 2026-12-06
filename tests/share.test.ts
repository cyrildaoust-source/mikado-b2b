import test from "node:test";
import assert from "node:assert/strict";
import { shareExpiry } from "../app/services/share.server";
import { endOfBrusselsDay, validityFrom } from "../app/domain/quote";
import { safeLogo, sellerLines } from "../app/domain/seller";

const issued = new Date("2026-11-26T10:00:00Z");

test("lien en ligne : fin du jour de validité, un mois au plus", () => {
  assert.equal(
    shareExpiry("2026-12-20", issued, issued).toISOString(),
    "2026-12-20T22:59:59.999Z",
  );
  // Au-delà d'un mois : fin du même jour le mois suivant, à Bruxelles
  // (constat 30 : plus 31 jours à l'heure d'émission).
  assert.equal(
    shareExpiry("2027-06-01", issued, issued).toISOString(),
    "2026-12-26T22:59:59.999Z",
  );
  assert.throws(() => shareExpiry("2026-11-01", issued, issued), /passée/);
});

// Audit, constat 30 : une seule échéance, jour imprimé jusqu'à 23 h 59 à Bruxelles.
test("validité : émis le 5 décembre à 10 h, valable tout le 5 janvier", () => {
  const at = new Date("2026-12-05T09:00:00Z"); // 10 h à Bruxelles
  const day = validityFrom(at);
  assert.equal(day, "2027-01-05");
  const end = shareExpiry(day, at, at);
  assert.equal(end.toISOString(), "2027-01-05T22:59:59.999Z");
  const minus1s = new Date(end.getTime() - 1000);
  assert.ok(shareExpiry(day, at, minus1s) > minus1s, "une seconde avant : valable");
  assert.throws(() => shareExpiry(day, at, new Date(end.getTime() + 1)), /passée/, "après : expiré");
});

test("validité : fin de mois et changements d'heure", () => {
  assert.equal(validityFrom(new Date("2027-01-31T12:00:00Z")), "2027-02-28");
  // Été (UTC+2) et hiver (UTC+1).
  assert.equal(endOfBrusselsDay("2027-07-15").toISOString(), "2027-07-15T21:59:59.999Z");
  assert.equal(endOfBrusselsDay("2027-01-15").toISOString(), "2027-01-15T22:59:59.999Z");
  // Jours de changement d'heure : 28 mars et 31 octobre 2027.
  assert.equal(endOfBrusselsDay("2027-03-28").toISOString(), "2027-03-28T21:59:59.999Z");
  assert.equal(endOfBrusselsDay("2027-10-31").toISOString(), "2027-10-31T22:59:59.999Z");
  // Émis à 23 h 30 à Bruxelles le 31 mars (21 h 30 UTC) : jour de Bruxelles.
  assert.equal(validityFrom(new Date("2027-03-31T21:30:00Z")), "2027-04-30");
});

test("offre d'un cabinet : jamais les coordonnées de Mikado Deco", () => {
  const firm = {
    name: "Atelier",
    address: "Rue 1",
    email: "",
    website: "",
    vat: "BE1",
    phone: "02 000 00 00",
    kind: "firm" as const,
  };
  assert.deepEqual(sellerLines(firm), { address: "Rue 1", contact: ["02 000 00 00"] });
  assert.deepEqual(sellerLines(undefined).contact, [
    "shop@mikadodeco.be",
    "www.mikadodeco.be",
  ]);
  assert.equal(safeLogo("data:image/png;base64,iVBORw0KGgo="), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(safeLogo("data:image/svg+xml;base64,PHN2Zz4="), undefined);
  assert.equal(safeLogo("https://evil.test/x.png"), undefined);
});
