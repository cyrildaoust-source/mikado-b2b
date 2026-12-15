import test from "node:test";
import assert from "node:assert/strict";
import {
  gql,
  definiteRejection,
  ShopifyTimeout,
  type Admin,
} from "../app/services/shopify-api.server";

const never: Admin = { graphql: () => new Promise<Response>(() => {}) };
const slowBody: Admin = {
  // Réponse 200 dont le corps n'arrive jamais.
  graphql: async () => new Response(new ReadableStream({ start() {} }), { status: 200 }),
};

test("lecture lente : abandon au délai, message de lecture", async () => {
  process.env.SHOPIFY_READ_TIMEOUT_MS = "50";
  const t = Date.now();
  await assert.rejects(
    () => gql(never, "query { shop { name } }"),
    (cause: unknown) => {
      assert.ok(cause instanceof ShopifyTimeout);
      assert.equal(cause.write, false);
      return true;
    },
  );
  assert.ok(Date.now() - t < 1000);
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
  assert.equal(definiteRejection(err), false);
  assert.equal(calls, 1, "jamais rejouée d'office");
});
