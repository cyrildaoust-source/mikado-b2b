import { test } from "node:test";
import assert from "node:assert/strict";
import { loader } from "../app/routes/app.$";

test("la page attrape-tout renvoie un 404 sans texte à afficher", async () => {
  try {
    await loader();
  } catch (error) {
    assert.ok(error instanceof Response);
    assert.equal(error.status, 404);
    assert.equal(await error.text(), "");
    return;
  }
  assert.fail("La route devait lever une réponse 404.");
});
