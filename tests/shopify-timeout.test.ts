import test from "node:test";
import assert from "node:assert/strict";
import {
  gql,
  definiteRejection,
  ShopifyTimeout,
  type Admin,
} from "../app/services/shopify-api.server";

// Constat 79 : un appel Shopify qui tarde ne bloque pas la page ; une écriture
// sans réponse reste incertaine, jamais rejouée d'office.
const never: Admin = { graphql: () => new Promise<Response>(() => {}) };
const slowBody: Admin = {
  graphql: async () =>
    // SAFETY: fixture partielle : le test n'exerce que ces champs.
    ({
      ok: true,
      status: 200,
      json: () => new Promise(() => {}),
    }) as unknown as Response,
};

test("lecture lente : abandon au délai, message de lecture", async () => {
  process.env.SHOPIFY_READ_TIMEOUT_MS = "50";
  const t = Date.now();
  await assert.rejects(
    () => gql(never, "query { shop { name } }"),
    (e: unknown) => {
      assert.ok(e instanceof ShopifyTimeout);
      // SAFETY: la fonction testée ne rejette qu'avec un ShopifyTimeout.
      assert.equal((e as ShopifyTimeout).write, false);
      return true;
    },
  );
  assert.ok(Date.now() - t < 1000);
  // Le corps qui n'arrive pas compte aussi.
  await assert.rejects(
    () => gql(slowBody, "{ shop { name } }"),
    ShopifyTimeout,
  );
});

test("écriture lente : incertaine, pas une rejection définitive", async () => {
  process.env.SHOPIFY_WRITE_TIMEOUT_MS = "50";
  let calls = 0;
  const admin: Admin = {
    graphql: () => (calls++, new Promise<Response>(() => {})),
  };
  const err = await gql(
    admin,
    "mutation { draftOrderCreate(input: {}) { draftOrder { id } } }",
  ).catch((e) => e);
  assert.ok(err instanceof ShopifyTimeout);
  assert.equal(err.write, true);
  assert.match(err.message, /Vérifiez le résultat avant de relancer/);
  // La conversion classe ce cas « incertain » : il se vérifie avant d'être rejoué.
  assert.equal(definiteRejection(err), false);
  assert.equal(calls, 1, "jamais rejouée d'office");
});
