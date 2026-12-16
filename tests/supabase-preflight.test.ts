import test from "node:test";
import { accessCheck } from "../scripts/check-production";
import assert from "node:assert/strict";
import { authChecks, inspectPreview } from "../scripts/supabase-preflight";

test("la préparation refuse les inscriptions publiques et les réponses incomplètes", async () => {
  const ready = (s?: Parameters<typeof authChecks>[0]) => Object.values(authChecks(s)).every(Boolean);
  const external = { email: true, anonymous_users: false };
  assert.ok(ready({ disable_signup: true, external }));
  assert.ok(!ready({ disable_signup: false, external }));
  assert.ok(!ready({ disable_signup: true, external: { email: true, anonymous_users: true } }));
  assert.ok(!ready({ disable_signup: true, external: { email: true } }));
  assert.ok(!ready({ disable_signup: true, external: { email: false, anonymous_users: false } }));
  assert.ok(!ready());
  if (process.env.VERCEL_ENV !== "preview") await assert.rejects(inspectPreview(true));
});

test("le diagnostic de récupération est limité au commit autorisé de main en production", () => {
  const sha = "1b".repeat(20);
  const production = { VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: sha };
  assert.equal(accessCheck(production), false);
  const env = { ...production, MIKADO_ACCESS_CHECK: sha };
  assert.equal(accessCheck(env), true);
  for (const change of [
    { VERCEL_ENV: "preview" }, { VERCEL_GIT_COMMIT_REF: "autre" }, { VERCEL: "0" },
    { MIKADO_ACCESS_CHECK: "off" }, { VERCEL_GIT_COMMIT_SHA: "c".repeat(40) },
  ]) assert.equal(accessCheck({ ...env, ...change }), false);
});
