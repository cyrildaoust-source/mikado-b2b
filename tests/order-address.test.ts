import { test } from "node:test";
import assert from "node:assert/strict";
import type { FormFields } from "../app/domain/form-value";

// Adresse de livraison demandée à la commande (Cyril, 13/12/2026).

test("adresse à la commande : chaque champ refusé nomme le champ à corriger", async () => {
  const { readOrderAddress, OrderAddressError } =
    await import("../app/domain/order-address");
  const ok = {
    shipAddress1: "Avenue Brugmann 12",
    shipZip: "1180",
    shipCity: "Uccle",
    shipCountry: "BE",
    shipPhone: "0470 12 34 56",
  };
  assert.deepEqual(readOrderAddress(ok), {
    address1: "Avenue Brugmann 12",
    address2: "",
    zip: "1180",
    city: "Uccle",
    countryCode: "BE",
    phone: "0470 12 34 56",
  });
  const field = (raw: FormFields) => {
    try {
      readOrderAddress(raw);
      return "";
    } catch (e) {
      assert.ok(e instanceof OrderAddressError);
      return e.field;
    }
  };
  assert.equal(field({ ...ok, shipAddress1: " " }), "shipAddress1");
  assert.equal(field({ ...ok, shipZip: "" }), "shipZip");
  assert.equal(field({ ...ok, shipZip: "118" }), "shipZip");
  assert.equal(field({ ...ok, shipCity: "" }), "shipCity");
  assert.equal(field({ ...ok, shipPhone: "0470" }), "shipPhone");
  // Test complet du 14/12/2026 : le livreur appelle, le téléphone est requis.
  assert.equal(field({ ...ok, shipPhone: "" }), "shipPhone");
  assert.equal(field({ ...ok, shipPhone: "+32 470 12 34 56" }), "");
  assert.equal(field({ ...ok, shipPhone: "+33 6 12 34 56 78" }), "");
  assert.equal(field({ ...ok, shipPhone: "0470 12 34 56 7" }), "shipPhone");
  assert.equal(field({ ...ok, shipPhone: "+32 470 12" }), "shipPhone");
  assert.equal(field({ ...ok, shipPhone: "appelez-moi" }), "shipPhone");
  assert.equal(field({ ...ok, shipPhone: "0470 12 34 56" }), "");
});

test("adresse à la commande : reprise seulement quand le devis n'en avait pas", async () => {
  const { withOrderAddress } = await import("../app/domain/order-address");
  const { emptyQuote } = await import("../app/domain/quote");
  const s = emptyQuote();
  const json = JSON.stringify({
    address1: "Rue 1",
    address2: "",
    zip: "1000",
    city: "Bruxelles",
    countryCode: "BE",
    phone: "0470123456",
  });
  const filled = withOrderAddress(s, json);
  assert.equal(filled.shipping.address1, "Rue 1");
  assert.equal(
    filled.billing.city,
    s.billingSame ? "Bruxelles" : s.billing.city,
  );
  assert.equal(filled.phone, "0470123456");
  const own = {
    ...s,
    shipping: {
      ...s.shipping,
      address1: "Place 2",
      zip: "1180",
      city: "Uccle",
    },
  };
  assert.equal(withOrderAddress(own, json), own);
  assert.equal(withOrderAddress(s, null), s);
  assert.equal(withOrderAddress(s, "pas du json"), s);
});
