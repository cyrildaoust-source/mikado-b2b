import test from "node:test";
import assert from "node:assert/strict";
import { firmIssue, firmProblem, firmSchema, storedFirmIssue, type FirmInput } from "../app/services/firm.server";
import { boxNumber, formatAddress, parseLegacyAddress } from "../app/domain/postal-address";
import { citiesFor, cityConflicts } from "../app/services/postcodes.server";

const base = {
  name: "Atelier A",
  street: "Avenue Brugmann 12",
  box: "3",
  postalCode: "1180",
  city: "Uccle",
  vat: "BE0403170701",
  phone: "",
  email: "",
  website: "",
};

test("adresse du bureau : champs, Belgique par défaut, forme imprimée", () => {
  const f = firmSchema.parse({ ...base, legacyAddress: "ancienne adresse" });
  assert.equal(f.country, "BE");
  assert.equal(f.address, "Avenue Brugmann 12, bte 3\n1180 Uccle");
  assert.equal(
    firmSchema.parse({ ...base, street: "", box: "", postalCode: "", city: "", legacyAddress: "Rue 1" }).address,
    "Rue 1",
  );
  assert.equal(
    formatAddress({ street: "Rue de Rivoli 10", box: "", postalCode: "75001", city: "Paris", country: "FR" }),
    "Rue de Rivoli 10\n75001 Paris\nFrance",
  );
});

test("adresse du bureau : contrôles avant l'enregistrement", () => {
  const p = (patch: Partial<FirmInput>) => firmProblem(firmSchema.parse({ ...base, ...patch }));
  assert.equal(p({}), null);
  assert.match(p({ street: "Avenue Brugmann" })!, /numéro/);
  assert.match(p({ postalCode: "118" })!, /quatre chiffres/);
  assert.match(p({ postalCode: "0000" })!, /0000 n'existe pas/);
  assert.match(p({ postalCode: "1001" })!, /n'existe pas en Belgique/);
  assert.match(p({ city: "" })!, /commune/);
  assert.equal(p({ country: "FR", postalCode: "75011", city: "Paris" }), null);
  assert.equal(firmSchema.parse({ ...base, country: "NL", postalCode: "1017ab" }).postalCode, "1017 AB");
  assert.throws(() => firmSchema.parse({ ...base, country: "XX" }));
});

test("adresse du bureau : « s/n » et champ visé (audit du 11/12/2026)", () => {
  const i = (patch: Partial<FirmInput>) => firmIssue(firmSchema.parse({ ...base, ...patch }));
  assert.equal(i({ street: "Château de la Hulpe, s/n" }), null);
  assert.equal(i({ street: "Ferme du Moulin S/N" }), null);
  assert.equal(i({ street: "Avenue Brugmann" })?.field, "street");
  assert.match(i({ street: "Avenue Brugmann" })!.message, /s\/n/);
  assert.equal(i({ postalCode: "118" })?.field, "postalCode");
  assert.equal(i({ city: "" })?.field, "city");
  assert.equal(storedFirmIssue({ ...base, street: "Avenue Brugmann" })?.field, "street");
  assert.equal(storedFirmIssue({ ...base }), null);
});

test("ancienne adresse libre : découpée seulement si elle se lit", () => {
  assert.deepEqual(parseLegacyAddress("Avenue Brugmann 12 bte 3\n1180 Uccle"), {
    street: "Avenue Brugmann 12",
    box: "3",
    postalCode: "1180",
    city: "Uccle",
    country: "BE",
  });
  assert.equal(parseLegacyAddress("RUE NEUVE 1\n1000 BRUXELLES")?.city, "BRUXELLES");
  assert.equal(parseLegacyAddress("Rue X 1, B-1050 Ixelles, Belgique")?.city, "Ixelles");
  assert.equal(parseLegacyAddress("Uccle"), null);
});

test("code postal belge : communes proposées", () => {
  assert.deepEqual(citiesFor("1180"), ["Uccle"]);
  assert.ok(citiesFor("4000").length > 1);
  assert.deepEqual(citiesFor("0000"), []);
});

test("communes belges : détecter une ancienne commune sans exclure les variantes de nom", () => {
  assert.equal(cityConflicts("1050", "Uccle"), true);
  assert.equal(cityConflicts("1050", "ixelles"), false);
  assert.equal(cityConflicts("4000", "LIEGE"), false);
  assert.equal(cityConflicts("4000", "Rocourt"), false);
  assert.equal(cityConflicts("1180", "Ukkel"), false);
});

test("boîte saisie avec son libellé : pas de « bte bte »", () => {
  assert.equal(boxNumber("bte 3"), "3");
  assert.equal(boxNumber("Boîte 12A"), "12A");
  assert.equal(boxNumber("3"), "3");
  assert.equal(
    formatAddress({ street: "Avenue Brugmann 12", box: "bte 3", postalCode: "1180", city: "Uccle", country: "BE" }),
    "Avenue Brugmann 12, bte 3\n1180 Uccle",
  );
});
