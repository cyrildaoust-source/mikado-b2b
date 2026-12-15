import { test } from "node:test";
import assert from "node:assert/strict";
import { fillEmpty } from "../app/domain/address";
import { placeAddress, placesLanguage, suggestAddresses } from "../app/services/places.server";

test("recherche d'adresse : langue du client, français par défaut", () => {
  assert.equal(placesLanguage("nl"), "nl");
  assert.equal(placesLanguage("en"), "en");
  assert.equal(placesLanguage("fr"), "fr");
  assert.equal(placesLanguage("de"), "fr");
  assert.equal(placesLanguage(undefined), "fr");
});

test("recherche d'adresse : la langue part vers Google, suggestions et détail", async () => {
  const sent: string[] = [];
  const realFetch = globalThis.fetch;
  const realKey = process.env.GOOGLE_MAPS_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = "cle-de-test";
  // SAFETY: faux fetch : suggestAddresses n'appelle que la forme (url, init).
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    sent.push(String(url), String(init?.body ?? ""));
    return new Response(JSON.stringify({ suggestions: [], addressComponents: [] }));
  }) as typeof fetch;
  try {
    await suggestAddresses("Korenmarkt 1", "s1", "be", "nl");
    await placeAddress("ChIJabcdefghij", "s1", "nl");
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = realKey;
  }
  assert.equal(JSON.parse(sent[1]!).languageCode, "nl");
  assert.match(sent[2]!, /languageCode=nl/);
});

test("adresse choisie : code postal et commune remplis seulement s'ils sont vides", () => {
  const picked = { zip: "9000", city: "Gent" };
  assert.deepEqual(fillEmpty({ zip: "", city: " " }, picked), picked);
  assert.deepEqual(fillEmpty({ zip: "9050", city: "" }, picked), { zip: "9050", city: "Gent" });
  assert.deepEqual(fillEmpty({ zip: "9050", city: "Gentbrugge" }, picked), {
    zip: "9050",
    city: "Gentbrugge",
  });
});
