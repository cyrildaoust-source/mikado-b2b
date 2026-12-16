import { test } from "node:test";
import assert from "node:assert/strict";
import { transferStage } from "../scripts/supabase-transfer";
import { spawnSync } from "node:child_process";

const hash = "3a".repeat(20);
const env = {
  VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: hash,
  DATABASE_NEON_PROJECT_ID: "projet-source", SUPABASE_PROJECT_REF: "projetcible",
  POSTGRES_POOLER_HOST: "hote", DATABASE_URL: "transaction", DATABASE_URL_UNPOOLED: "session",
  SESSION_SECRET: "test", MIKADO_MIGRATION: "freeze/projet-source/" + hash,
};

test("une autorisation de transfert ne vaut que pour la source, la phase et la version prévues", () => {
  assert.equal(transferStage(env), "freeze");
  for (const stage of ["copy", "resume"]) {
    const input = { ...env, MIKADO_MIGRATION: stage + "/projet-source/" + hash, MIKADO_BACKEND: "supabase" };
    assert.equal(transferStage(input), stage);
    for (const change of [
      { VERCEL: "0" }, { VERCEL_ENV: "preview" }, { VERCEL_GIT_COMMIT_REF: "autre" },
      { VERCEL_GIT_COMMIT_SHA: "4b".repeat(20) }, { DATABASE_NEON_PROJECT_ID: "autre" },
      { MIKADO_BACKEND: "postgres" }, { SUPABASE_PROJECT_REF: "" }, { POSTGRES_POOLER_HOST: "" },
      { MIKADO_MIGRATION: input.MIKADO_MIGRATION + "/suite" }, { SESSION_SECRET: "" }, { APP_DEMO_MODE: "true" },
    ]) assert.throws(() => transferStage({ ...input, ...change }));
  }
  assert.throws(() => transferStage({ ...env, MIKADO_BACKEND: "supabase" }));
});

test("une demande de transfert invalide arrête le build avant les outils PostgreSQL", () => {
  const result = spawnSync("bash", ["scripts/vercel-build.sh"], {
    env: { ...env, PATH: process.env.PATH, VERCEL_GIT_COMMIT_REF: "autre" }, encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MIKADO_TRANSFER interrompu autorisation/);
  assert.doesNotMatch(result.stdout + result.stderr, /session|projet-source|projetcible|dnf|prisma/i);
});
