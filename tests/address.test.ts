import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlaceAddress } from "../app/domain/address";

const c = (longText: string, types: string[], shortText = longText) => ({ longText, shortText, types });

test("adresse belge : rue puis numéro, code postal et ville", () => {
  const a = parsePlaceAddress({
    formattedAddress: "Chaussée d'Alsemberg 999, 1180 Uccle, Belgique",
    addressComponents: [
      c("999", ["street_number"]),
      c("Chaussée d'Alsemberg", ["route"]),
      c("Uccle", ["locality", "political"]),
      c("Belgique", ["country", "political"], "BE"),
      c("1180", ["postal_code"]),
    ],
  });
  assert.deepEqual(a, {
    address1: "Chaussée d'Alsemberg 999",
    zip: "1180",
    city: "Uccle",
    countryCode: "BE",
    country: "Belgique",
  });
});

test("adresse française : numéro devant", () => {
  const a = parsePlaceAddress({
    addressComponents: [
      c("12", ["street_number"]),
      c("Rue de Rivoli", ["route"]),
      c("Paris", ["locality"]),
      c("France", ["country"], "FR"),
      c("75001", ["postal_code"]),
    ],
  });
  assert.equal(a.address1, "12 Rue de Rivoli");
  assert.equal(a.countryCode, "FR");
});

test("adresse britannique : numéro devant, ville postale et code alphanumérique", () => {
  const a = parsePlaceAddress({
    addressComponents: [
      c("10", ["street_number"]),
      c("Downing Street", ["route"]),
      c("London", ["postal_town"]),
      c("United Kingdom", ["country"], "GB"),
      c("SW1A 2AA", ["postal_code"]),
    ],
  });

  assert.equal(a.address1, "10 Downing Street");
  assert.equal(a.city, "London");
  assert.equal(a.zip, "SW1A 2AA");
});

test("sans rue, la première partie de l'adresse complète", () => {
  const a = parsePlaceAddress({ formattedAddress: "Atomium, 1020 Bruxelles, Belgique", addressComponents: [] });
  assert.equal(a.address1, "Atomium");
  assert.equal(a.zip, "");
});
