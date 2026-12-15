import test from "node:test";
import assert from "node:assert/strict";
import { underLimit } from "../../app/services/throttle.server";

test("underLimit : vrai jusqu'à la limite, puis faux dans la fenêtre", async () => {
  const key = `test:${Date.now()}`;
  assert.equal(await underLimit(key, 2, 60), true);
  assert.equal(await underLimit(key, 2, 60), true);
  assert.equal(await underLimit(key, 2, 60), false);
  assert.equal(await underLimit(`${key}:autre`, 2, 60), true);
});
