import test from "node:test";
import assert from "node:assert/strict";
import { authChecks, inspectTarget } from "../scripts/supabase-preflight";

test("la préparation refuse les inscriptions publiques et les réponses incomplètes", async () => {
  const ready = (s?: Parameters<typeof authChecks>[0]) => Object.values(authChecks(s)).every(Boolean);
  const external = { email: true, anonymous_users: false };
  assert.ok(ready({ disable_signup: true, external }));
  assert.ok(!ready({ disable_signup: false, external }));
  assert.ok(!ready({ disable_signup: true, external: { email: true, anonymous_users: true } }));
  assert.ok(!ready({ disable_signup: true, external: { email: true } }));
  assert.ok(!ready({ disable_signup: true, external: { email: false, anonymous_users: false } }));
  assert.ok(!ready());
  if (process.env.VERCEL_ENV !== "production") await assert.rejects(inspectTarget(true));
});
