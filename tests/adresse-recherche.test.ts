import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FirmAddress } from "../app/components/account/FirmAddress";
import { AddressFields } from "../app/components/quote/CustomerCard";
import { OrderAddressFields } from "../app/components/quote/OrderAddressFields";
import { fillEmpty } from "../app/domain/address";
import { COUNTRIES, postalCodeInput, postalCodeValid } from "../app/domain/postal-address";
import { emptyQuote } from "../app/domain/quote";
import { LangProvider } from "../app/i18n/react";
import { placeAddress, placesLanguage, suggestAddresses } from "../app/services/places.server";

test("recherche d'adresse : langue du client, français par défaut", () => {
  assert.equal(placesLanguage("nl"), "nl");
  assert.equal(placesLanguage("en"), "en");
  assert.equal(placesLanguage("fr"), "fr");
  assert.equal(placesLanguage("de"), "fr");
  assert.equal(placesLanguage(undefined), "fr");
});

test("recherche d'adresse : suggestions limitées au pays choisi et détail dans la langue du client", async () => {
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
    for (const [code] of COUNTRIES) {
      const region = code.toLowerCase();
      await suggestAddresses("Korenmarkt 1", "s1", region, "nl");
      const body = JSON.parse(sent.at(-1)!);
      assert.equal(body.languageCode, "nl");
      assert.equal(body.regionCode, region);
      assert.deepEqual(body.includedRegionCodes, [region]);
    }
    await placeAddress("ChIJabcdefghij", "s1", "nl");
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
    else process.env.GOOGLE_MAPS_API_KEY = realKey;
  }

  assert.match(sent.at(-2)!, /languageCode=nl/);
});

test("le clavier et l’exemple suivent le format du code postal", () => {
  for (const [code] of COUNTRIES) {
    const { placeholder, inputMode } = postalCodeInput(code);
    assert.ok(placeholder && postalCodeValid(code, placeholder), code);
    assert.equal(inputMode, ["NL", "GB"].includes(code) ? "text" : "numeric", code);
  }

  assert.equal(postalCodeInput("CA").inputMode, "text");
});

test("bureau, client et livraison : le pays traduit précède la rue et prépare la saisie", () => {
  const render = (children: ReactElement) =>
    renderToStaticMarkup(createElement(LangProvider, { lang: "nl", children }));

  const office = render(createElement(FirmAddress, {
    initial: { street: "", box: "", city: "", postalCode: "", country: "NL" },
  }));

  const customer = render(createElement(AddressFields, {
    value: { ...emptyQuote().shipping, countryCode: "NL" },
    onChange: () => {},
  }));

  const order = render(createElement(OrderAddressFields, {
    intro: "",
    errors: { shipAddress1: "Indiquez la rue et le numéro." },
    defaults: { countryCode: "NL" },
  }));

  for (const html of [office, customer, order]) {
    assert.match(html, /<option value="NL" selected="">Nederland<\/option>/);
    assert.ok(html.indexOf("Nederland") < html.indexOf('role="combobox"'));
    assert.match(html, /<input[^>]*placeholder="1017 AB"[^>]*inputMode="text"/);
    assert.doesNotMatch(html, /1180|Brugmann|Ukkel/);
  }

  assert.match(order, /<input[^>]*name="shipAddress1"[^>]*aria-describedby="[^"]+"[^>]*aria-invalid="true"/);
  assert.match(order, /name="shipPhone"[^>]*placeholder="\+31 …"/);
  assert.doesNotMatch(order, /0470/);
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
