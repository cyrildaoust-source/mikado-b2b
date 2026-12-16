import { test } from "node:test";
import assert from "node:assert/strict";
import { clientLoader } from "../app/routes/app.catalogue._index";

function loadWithFailure(search: string, error: unknown) {
  const pattern = "/app/catalogue";
  const url = new URL(pattern + search, "http://localhost");

  return clientLoader({
    request: new Request(url),
    url,
    pattern,
    params: {},
    context: {},
    serverLoader: async () => { throw error; },
  });
}

test("une coupure à l’ouverture du volet laisse le devis et sa recherche disponibles", async () => {
  const error = new TypeError("Failed to fetch");
  const result = await loadWithFailure("?panneau=devis&q=table", error);

  assert.equal(result.filters.q, "table");
  assert.match(result.error ?? "", /indisponible/);
  assert.deepEqual(result.items, []);
  await assert.rejects(loadWithFailure("?q=table", error), error);
});

test("une interdiction d’accès au catalogue reste une erreur dans le volet", async () => {
  for (const denied of [
    new Response(null, { status: 403 }),
    { status: 403, statusText: "Forbidden", data: "Accès refusé", internal: false },
  ]) {
    await assert.rejects(loadWithFailure("?panneau=devis", denied), (error) => error === denied);
  }
});
