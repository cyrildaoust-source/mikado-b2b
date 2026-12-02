import test from "node:test";
import assert from "node:assert/strict";
import {
  firmMissing,
  firmProblem,
  firmSchema,
  sniffImage,
} from "../app/services/firm.server";
import {
  formatAddress,
  fromPlaceComponents,
  parseLegacyAddress,
  vatProblem,
} from "../app/domain/address";
import { citiesFor } from "../app/services/postcodes.server";
import { addressDetails, suggestAddresses } from "../app/services/places.server";

const base = {
  kind: "company",
  name: " Atelier A ",
  street: "Avenue Brugmann 12",
  box: "3",
  postalCode: "1180",
  city: "Uccle",
  country: "BE",
  vat: "be 0403.170.701",
  phone: "",
  email: "",
  website: "",
};

test("fiche cabinet : TVA normalisée, e-mail vide admis", () => {
  const f = firmSchema.parse(base);
  assert.equal(f.name, "Atelier A");
  assert.equal(f.vat, "BE0403170701");
  assert.equal(firmProblem(f), null);
  assert.equal(firmSchema.parse({ ...base, vat: "0403170701" }).vat, "BE0403170701");
  assert.equal(firmSchema.parse({ ...base, vat: "BE403170701" }).vat, "BE0403170701");
  assert.throws(() => firmSchema.parse({ ...base, email: "pas-un-mail" }));
  assert.throws(() => firmSchema.parse({ ...base, country: "XX" }));
});

test("TVA belge : chiffres de contrôle modulo 97", () => {
  assert.equal(vatProblem("BE0403170701"), null);
  assert.match(vatProblem("BE0403170702")!, /n'existe pas/);
  assert.match(vatProblem("BE2403170701")!, /commençant par 0 ou 1/);
  assert.equal(vatProblem("FR40303265045"), null);
  assert.match(vatProblem("12AB")!, /deux lettres/);
  assert.equal(vatProblem(""), null);
});

test("adresse : contrôles avant l'enregistrement", () => {
  const p = (patch: object) => firmProblem(firmSchema.parse({ ...base, ...patch }));
  assert.match(p({ street: "Avenue Brugmann" })!, /numéro/);
  assert.match(p({ postalCode: "118" })!, /quatre chiffres/);
  assert.match(p({ postalCode: "1001" })!, /n'existe pas en Belgique/);
  assert.match(p({ city: "" })!, /commune/);
  assert.equal(p({ country: "FR", postalCode: "75011", city: "Paris" }), null);
  assert.equal(p({ country: "NL", postalCode: "1017ab", city: "Amsterdam" }), null);
  assert.equal(firmSchema.parse({ ...base, country: "NL", postalCode: "1017ab" }).postalCode, "1017 AB");
  // Adresse vide : admise à l'enregistrement, signalée comme manquante.
  assert.equal(p({ street: "", postalCode: "", city: "" }), null);
});

test("adresse imprimée : boîte, code postal et pays hors Belgique", () => {
  const a = { street: "Avenue Brugmann 12", box: "3", postalCode: "1180", city: "Uccle", country: "BE" };
  assert.equal(formatAddress(a), "Avenue Brugmann 12, bte 3\n1180 Uccle");
  assert.equal(
    formatAddress({ ...a, box: "", postalCode: "75011", city: "Paris", country: "FR" }),
    "Avenue Brugmann 12\n75011 Paris\nFrance",
  );
  assert.equal(formatAddress({ ...a, city: "" }), "");
});

test("ancienne adresse libre : découpée seulement si elle se lit", () => {
  assert.deepEqual(parseLegacyAddress("Avenue Brugmann 12 bte 3\n1180 Uccle"), {
    street: "Avenue Brugmann 12",
    box: "3",
    postalCode: "1180",
    city: "Uccle",
    country: "BE",
  });
  assert.equal(parseLegacyAddress("Rue X 1, B-1050 Ixelles, Belgique")?.city, "Ixelles");
  assert.equal(parseLegacyAddress("Rue de Rivoli 10, 75001 Paris")?.country, "FR");
  assert.equal(parseLegacyAddress("Uccle"), null);
  assert.equal(parseLegacyAddress("Avenue Brugmann, 1180 Uccle"), null);
});

test("code postal belge : communes proposées", () => {
  assert.deepEqual(citiesFor("1180"), ["Uccle"]);
  assert.ok(citiesFor("4000").length > 1);
  assert.deepEqual(citiesFor("0000"), []);
});

test("Google Places : composants rangés en rue, code postal et commune", () => {
  const a = fromPlaceComponents([
    { longText: "12", types: ["street_number"] },
    { longText: "Avenue Brugmann", types: ["route"] },
    { longText: "Uccle", types: ["locality", "political"] },
    { longText: "1180", types: ["postal_code"] },
    { longText: "Belgique", shortText: "BE", types: ["country", "political"] },
  ]);
  assert.deepEqual(a, {
    street: "Avenue Brugmann 12",
    box: "",
    postalCode: "1180",
    city: "Uccle",
    country: "BE",
    complete: true,
  });
  assert.equal(fromPlaceComponents([{ longText: "Rue Neuve", types: ["route"] }]).complete, false);
});

test("Google Places : appels serveur, clé jamais renvoyée", async () => {
  const old = process.env.GOOGLE_PLACES_API_KEY;
  const calls: { url: string; init?: RequestInit }[] = [];
  const fake = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("places:autocomplete"))
      return Response.json({
        suggestions: [
          { placePrediction: { placeId: "ChIJabcdefghij", structuredFormat: { mainText: { text: "Avenue Brugmann 12" }, secondaryText: { text: "1180 Uccle, Belgique" } } } },
        ],
      });
    return Response.json({
      id: "ChIJabcdefghij",
      addressComponents: [
        { longText: "12", types: ["street_number"] },
        { longText: "Avenue Brugmann", types: ["route"] },
        { longText: "Uccle", types: ["locality"] },
        { longText: "1180", types: ["postal_code"] },
        { shortText: "BE", types: ["country"] },
      ],
    });
  }) as typeof fetch;
  try {
    delete process.env.GOOGLE_PLACES_API_KEY;
    assert.deepEqual(await suggestAddresses("brugmann", "s1", fake), []);
    assert.equal(calls.length, 0);
    process.env.GOOGLE_PLACES_API_KEY = "cle-test";
    const s = await suggestAddresses("brugmann 12", "s1", fake);
    assert.deepEqual(s, [{ id: "ChIJabcdefghij", main: "Avenue Brugmann 12", secondary: "1180 Uccle, Belgique" }]);
    const body = JSON.parse(String(calls[0].init?.body));
    assert.equal(body.sessionToken, "s1");
    assert.deepEqual(body.includedRegionCodes, ["be", "fr", "lu", "nl", "de"]);
    const d = await addressDetails("ChIJabcdefghij", "s1", fake);
    assert.equal(d?.postalCode, "1180");
    assert.match(calls[1].url, /sessionToken=s1/);
    assert.equal(JSON.stringify(d).includes("cle-test"), false);
    // Identifiant douteux : aucun appel.
    assert.equal(await addressDetails("../x", "s1", fake), null);
    assert.equal(calls.length, 2);
  } finally {
    if (old === undefined) delete process.env.GOOGLE_PLACES_API_KEY;
    else process.env.GOOGLE_PLACES_API_KEY = old;
  }
});

test("fiche cabinet : champs requis pour une proposition", () => {
  assert.deepEqual(firmMissing({ name: "", address: "a", vat: "" }), [
    "le nom du cabinet",
    "le numéro de TVA",
  ]);
  assert.deepEqual(firmMissing({ name: "n", address: "a", vat: "v" }), []);
});

test("logo : le type vient du contenu, pas du nom", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]);
  const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
  assert.equal(sniffImage(png), "image/png");
  assert.equal(sniffImage(jpg), "image/jpeg");
  assert.equal(sniffImage(webp), "image/webp");
  assert.equal(sniffImage(new TextEncoder().encode("<svg onload=x>")), null);
});
