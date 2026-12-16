import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

function run(env: Record<string, string>, failBuild = false) {
  const dir = mkdtempSync(join(tmpdir(), "vercel-build-"));
  const log = join(dir, "log");
  // Exécuter le validateur réel. Seules les commandes qui contacteraient
  // le serveur et les outils de construction sont simulés.
  writeFileSync(join(dir, "node"), `#!/usr/bin/env bash
case "$3" in
  scripts/check-production.ts|scripts/supabase-preview.ts)
    if [ "$4" != "--validate" ]; then
      echo "$3\${4:+ $4}" >> "${log}"
      exit "\${CHECK_STATUS:-0}"
    fi ;;
esac
exec "${process.execPath}" "$@"
`, { mode: 0o755 });
  writeFileSync(
    join(dir, "npx"),
    `#!/usr/bin/env bash
if [ -n "$EXPECTED_URL" ]; then
  [ "$DATABASE_URL" = "$EXPECTED_URL" ] && [ "$DATABASE_URL_UNPOOLED" = "$EXPECTED_SESSION" ] || exit 3
  echo "$*" >> "${log}"
  if [ "$1" = "prisma" ]; then
    echo "$DATABASE_URL"
    echo "$DATABASE_URL_UNPOOLED" >&2
  fi
else
  echo "$*" >> "${log}"
fi
${failBuild ? `[ "$1" = "react-router" ] && exit 2\n` : ""}exit 0\n`,
  );
  chmodSync(join(dir, "npx"), 0o755);

  const r = spawnSync("bash", ["scripts/vercel-build.sh"], {
    env: { PATH: `${dir}:${dirname(process.execPath)}:/usr/bin:/bin`, ...env },
    encoding: "utf8",
  });

  return { status: r.status, out: r.stdout, err: r.stderr, steps: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
}

test("cible absente ou inconnue : refus, rien n'est lancé", () => {
  const cases: Record<string, string>[] = [{ DATABASE_URL: "postgres://prod" }, { VERCEL_ENV: "staging", DATABASE_URL: "postgres://prod" }];

  for (const env of cases) {
    const r = run(env);
    assert.equal(r.status, 1);
    assert.deepEqual(r.steps, []);
  }
});

test("développement local sans migration", () => {
  const local = run({ VERCEL_ENV: "development", DATABASE_URL: "postgres://localhost/dev" });
  assert.equal(local.status, 0);
  assert.deepEqual(local.steps, ["prisma generate", "react-router build"]);
});

const marketplace = {
  VERCEL: "1", VERCEL_ENV: "production", MIKADO_BACKEND: "supabase",
  SUPABASE_URL: "https://mikado.supabase.co",
  SUPABASE_PROJECT_REF: "mikado",
  SUPABASE_SECRET_KEY: "sb_secret_exemple",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_exemple",
  POSTGRES_POOLER_HOST: "aws-0-eu-west-1.pooler.supabase.com",
  POSTGRES_PASSWORD: "exemple@#",
};

const legacy = {
  DATABASE_URL: "postgresql://old.invalid/legacy", DATABASE_URL_UNPOOLED: "postgresql://direct.invalid/legacy",
  PREVIEW_DATABASE_URL: "postgresql://old.invalid/test", PREVIEW_DATABASE_URL_UNPOOLED: "postgresql://direct.invalid/test",
};
const active = "scripts/check-production.ts";
const steps = ["prisma generate", active, "react-router build", "prisma migrate deploy"];

function expected(ref: string) {
  const base = `postgresql://postgres.${ref}:exemple%40%23@${marketplace.POSTGRES_POOLER_HOST}`;

  return {
    EXPECTED_URL: `${base}:6543/postgres?sslmode=require&pgbouncer=true`,
    EXPECTED_SESSION: `${base}:5432/postgres?sslmode=require`,
  };
}

test("les URL historiques ne suffisent jamais à autoriser une publication", () => {
  for (const mode of ["", "postgres", "inconnu"]) {
    for (const env of [
      { ...marketplace, ...legacy, MIKADO_BACKEND: mode },
      { ...marketplace, ...legacy, VERCEL_ENV: "preview", PREVIEW_MIKADO_BACKEND: mode },
    ]) {
      const result = run(env);
      assert.notEqual(result.status, 0);
      assert.deepEqual(result.steps, []);
      assert.doesNotMatch(result.err + result.out, /postgresql:|sb_secret|old\.invalid/);
    }
  }
});

test("production Supabase avec ou sans anciennes URL, contrôle avant publication et migration en dernier", () => {
  const env = { ...marketplace, ...expected("mikado") };
  for (const config of [env, { ...env, ...legacy }]) {
    const result = run(config);
    assert.equal(result.status, 0);
    assert.deepEqual(result.steps, steps);
    assert.doesNotMatch(result.err + result.out, /exemple|postgresql:|sb_secret/);
  }
  const failure = run(env, true);
  assert.equal(failure.status, 2);
  assert.deepEqual(failure.steps, steps.slice(0, 3));
  const guard = run({ ...env, CHECK_STATUS: "1" });
  assert.equal(guard.status, 1);
  assert.deepEqual(guard.steps, steps.slice(0, 2));
  for (const diff of [{ SUPABASE_PROJECT_REF: "autre" }, { POSTGRES_PASSWORD: "" }, { POSTGRES_POOLER_HOST: "" }]) {
    const mismatch = run({ ...env, ...legacy, ...diff });
    assert.notEqual(mismatch.status, 0);
    assert.deepEqual(mismatch.steps, []);
    assert.doesNotMatch(mismatch.err + mismatch.out, /exemple|postgresql:|sb_secret/);
  }
});

test("la préversion Marketplace exige son propre projet et ses propres identifiants", () => {
  const env = {
    ...marketplace, VERCEL_ENV: "preview",
    PREVIEW_MIKADO_BACKEND: "supabase", APP_DEMO_MODE: "true", MAIL_SIMULATE: "true",
    BETA_SUPABASE_URL: "https://demo.supabase.co", BETA_SUPABASE_PROJECT_REF: "demo",
    BETA_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo", BETA_SUPABASE_SECRET_KEY: "sb_secret_demo",
    BETA_POSTGRES_POOLER_HOST: marketplace.POSTGRES_POOLER_HOST,
    ...expected("demo"),
  };

  const missing = run({ ...env, ...legacy, PREVIEW_POSTGRES_PASSWORD: "ancienne-base" });
  assert.notEqual(missing.status, 0);
  assert.deepEqual(missing.steps, []);
  const valid = { ...env, BETA_POSTGRES_PASSWORD: marketplace.POSTGRES_PASSWORD };
  const expectedSteps = ["prisma generate", "scripts/supabase-preview.ts --active", "react-router build", "prisma migrate deploy"];
  assert.deepEqual(run(valid).steps, expectedSteps);
  const guard = run({ ...valid, CHECK_STATUS: "1" });
  assert.equal(guard.status, 1);
  assert.deepEqual(guard.steps, expectedSteps.slice(0, 2));
  const hash = "3a".repeat(20);
  for (const stage of ["init", "resume"]) {
    const setup = run({
      ...valid, VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: hash,
      SESSION_SECRET: "test", MIKADO_PREVIEW_MIGRATION: stage + "/" + hash,
    });
    assert.equal(setup.status, 0);
    assert.deepEqual(setup.steps, ["prisma generate", "react-router build", "scripts/supabase-preview.ts"]);
  }

  assert.equal(run({ ...valid, MAIL_SIMULATE: "false" }).status, 1);
  const same = run({
    ...valid, BETA_SUPABASE_URL: marketplace.SUPABASE_URL, BETA_SUPABASE_PROJECT_REF: "mikado",
  });

  assert.notEqual(same.status, 0);
  assert.deepEqual(same.steps, []);
  const collision = run({ ...valid, DATABASE_URL_UNPOOLED: valid.EXPECTED_SESSION });
  assert.notEqual(collision.status, 0);
  assert.deepEqual(collision.steps, []);
});

test("les URL Prisma manuelles restent utilisables sans intégration Marketplace", () => {
  const urls = expected("mikado");

  const manual = run({
    VERCEL: "1", VERCEL_ENV: "production", MIKADO_BACKEND: "supabase",
    SUPABASE_URL: marketplace.SUPABASE_URL, SUPABASE_SECRET_KEY: marketplace.SUPABASE_SECRET_KEY,
    SUPABASE_PUBLISHABLE_KEY: marketplace.SUPABASE_PUBLISHABLE_KEY,
    ...urls, DATABASE_URL: urls.EXPECTED_URL, DATABASE_URL_UNPOOLED: urls.EXPECTED_SESSION,
  });

  assert.equal(manual.status, 0);
  assert.deepEqual(manual.steps, steps);
  assert.doesNotMatch(manual.out + manual.err, /exemple|postgresql:|sb_secret/);
});
