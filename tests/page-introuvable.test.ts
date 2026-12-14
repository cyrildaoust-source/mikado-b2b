import { test } from "node:test";
import assert from "node:assert/strict";
import { loader } from "../app/routes/app.$";

test("la page attrape-tout renvoie un 404 sans texte à afficher", async () => {
  const thrown = await loader().then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(thrown instanceof Response);
  assert.equal(thrown.status, 404);
  assert.equal(await thrown.text(), "");
});
