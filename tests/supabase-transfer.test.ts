import { test } from "node:test";
import assert from "node:assert/strict";
import { transferStage } from "../scripts/supabase-transfer";
import { previewStage, verifyPreviewReceipt } from "../scripts/supabase-preview";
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


const preview = {
  VERCEL: "1", VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: hash,
  PREVIEW_MIKADO_BACKEND: "supabase", APP_DEMO_MODE: "true", MAIL_SIMULATE: "true", SESSION_SECRET: "test",
  BETA_SUPABASE_PROJECT_REF: "projetcible", BETA_SUPABASE_URL: "https://projetcible.supabase.co",
  BETA_SUPABASE_SECRET_KEY: "sb_secret_test", BETA_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  BETA_POSTGRES_POOLER_HOST: "aws-0-eu-central-1.pooler.supabase.com", BETA_POSTGRES_PASSWORD: "mot-de-passe",
};

test("la préversion exige une cible dédiée, main, la démo et les e-mails simulés sans dépendre de Neon", () => {
  for (const stage of ["init", "resume"]) {
    const input = { ...preview, MIKADO_PREVIEW_MIGRATION: stage + "/" + hash };
    assert.equal(previewStage(input), stage);
    for (const change of [
      { VERCEL: "0" }, { VERCEL_ENV: "production" }, { VERCEL_GIT_COMMIT_REF: "autre" },
      { VERCEL_GIT_COMMIT_SHA: "4b".repeat(20) }, { APP_DEMO_MODE: "false" }, { SESSION_SECRET: "" },
      { MAIL_SIMULATE: "" }, { BETA_SUPABASE_PROJECT_REF: "" }, { PREVIEW_MIKADO_BACKEND: "postgres" },
      { SUPABASE_PROJECT_REF: "projetcible" }, { BETA_POSTGRES_PASSWORD: "" }, { BETA_SUPABASE_SECRET_KEY: "" },
      { MIKADO_PREVIEW_MIGRATION: "copy/" + hash }, { MIKADO_PREVIEW_MIGRATION: stage + "/autre/" + hash },
      { MIKADO_PREVIEW_MIGRATION: input.MIKADO_PREVIEW_MIGRATION + "/suite" },
      { MIKADO_PREVIEW_MIGRATION: stage + "/123", VERCEL_GIT_COMMIT_SHA: "123" },
    ]) assert.throws(() => previewStage({ ...input, ...change }));
    assert.throws(() => transferStage(input));
  }
  assert.throws(() => previewStage(env));
});

test("seul un reçu privé du même projet et de la même version permet une reprise", () => {
  const row = { project: "demo", sha: hash, ready: false, restricted: true };
  verifyPreviewReceipt(row, "demo", hash);
  assert.throws(() => verifyPreviewReceipt(row, "demo"));
  assert.throws(() => verifyPreviewReceipt(row, "demo", "4b".repeat(20)));
  const active = { ...row, ready: true };
  verifyPreviewReceipt(active, "demo");
  assert.throws(() => verifyPreviewReceipt(active, "demo", hash));
  for (const expected of [hash, undefined]) {
    const receipt = expected ? row : active;
    assert.throws(() => verifyPreviewReceipt(undefined, "demo", expected));
    assert.throws(() => verifyPreviewReceipt(receipt, "production", expected));
    assert.throws(() => verifyPreviewReceipt({ ...receipt, restricted: false }, "demo", expected));
    assert.throws(() => verifyPreviewReceipt({ ...receipt, sha: "123" }, "demo", expected));
  }
});

test("la validation de préversion est locale et refuse tout argument supplémentaire", () => {
  for (const args of [["--validate"], ["--validate", "--force"], ["--active"], ["--force"]]) {
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/supabase-preview.ts", ...args], {
      env: { ...preview, MIKADO_PREVIEW_MIGRATION: "init/" + hash, PATH: "" }, encoding: "utf8",
    });
    assert.equal(result.status, args.length === 1 && args[0] === "--validate" ? 0 : 1);
    assert.doesNotMatch(result.stdout + result.stderr, /session|secret_test|projetcible|mot-de-passe|prisma/i);
  }
});

test("une autorisation de préversion expirée bloque le build avant toute écriture", () => {
  const result = spawnSync("bash", ["scripts/vercel-build.sh"], {
    env: { ...preview, MIKADO_PREVIEW_MIGRATION: "init/" + "4b".repeat(20), PATH: process.env.PATH },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MIKADO_PREVIEW interrompu autorisation/);
  assert.doesNotMatch(result.stdout + result.stderr, /session|secret_test|projetcible|mot-de-passe|dnf|prisma/i);
});
