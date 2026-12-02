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
import {
  displayName,
  ibanProblem,
  legalLines,
  normalizeIban,
  vatMention,
} from "../app/domain/firm-legal";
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
  const full = {
    kind: "company" as "company" | "individual", name: "Atelier A", address: "Rue 1\n1000 Bruxelles", vat: "BE0403170701",
    legalForm: "SRL", rpm: "Bruxelles",
    contactFirstName: "Anne", contactLastName: "Lemaire", email: "a@b.be", phone: "02",
  };
  // Sans IBAN : il est facultatif et n'empêche pas le partage (Cyril, 02/12/2026).
  assert.deepEqual(firmMissing(full), []);
  assert.deepEqual(firmMissing({ ...full, legalForm: "", rpm: "" }), [
    "la forme juridique",
    "le tribunal de l'entreprise (RPM)",
  ]);
  // Un indépendant n'a ni forme juridique ni RPM.
  assert.deepEqual(firmMissing({ ...full, kind: "individual" as const, legalForm: "", rpm: "" }), []);
  assert.deepEqual(firmMissing({ ...full, contactLastName: "" }), ["le prénom et le nom du contact"]);
});

test("mentions légales : TVA selon le régime, RPM, IBAN, Ordre", () => {
  const f = {
    kind: "company", name: "Atelier A", tradeName: "", legalForm: "SRL", vat: "BE0403170701",
    vatRegime: "liable", rpm: "Bruxelles", iban: "BE68539007547034", bic: "", orderNumber: "",
  };
  assert.equal(displayName(f), "Atelier A SRL");
  assert.equal(displayName({ ...f, name: "Atelier A srl" }), "Atelier A srl");
  assert.deepEqual(legalLines(f), ["TVA BE 0403.170.701 · RPM Bruxelles", "IBAN BE68 5390 0754 7034"]);
  assert.deepEqual(legalLines({ ...f, iban: "", bic: "GEBABEBB" }), ["TVA BE 0403.170.701 · RPM Bruxelles"]);
  assert.equal(vatMention(f.vat, "franchise"), "TVA 0403.170.701");
  assert.equal(vatMention(f.vat, "exempt"), "N° d'entreprise 0403.170.701");
  const solo = { ...f, kind: "individual", name: "Anne Lemaire", tradeName: "Studio L", legalForm: "", rpm: "Bruxelles", orderNumber: "B-12345" };
  assert.equal(displayName(solo), "Studio L · Anne Lemaire");
  assert.deepEqual(legalLines(solo), ["TVA BE 0403.170.701", "IBAN BE68 5390 0754 7034", "Ordre des architectes n° B-12345"]);
});

test("IBAN : clé modulo 97 et longueur belge", () => {
  assert.equal(ibanProblem("BE68539007547034"), null);
  assert.equal(ibanProblem("FR1420041010050500013M02606"), null);
  assert.match(ibanProblem("BE68539007547035")!, /n'existe pas/);
  assert.match(ibanProblem("BE6853900754703")!, /16 caractères/);
  assert.equal(normalizeIban("be68 5390 0754 7034"), "BE68539007547034");
  const f = firmSchema.parse({ ...base, iban: "be68 5390 0754 7035" });
  assert.match(firmProblem(f)!, /IBAN/);
  assert.match(firmProblem(firmSchema.parse({ ...base, bic: "GEB" }))!, /BIC/);
  assert.equal(firmSchema.parse({ ...base, rpm: "RPM Liège" }).rpm, "Liège");
  assert.throws(() => firmSchema.parse({ ...base, legalForm: "SPRL2" }));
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
