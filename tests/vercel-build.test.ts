import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

function run(env: Record<string, string>, failBuild = false) {
  const dir = mkdtempSync(join(tmpdir(), "vercel-build-"));
  const log = join(dir, "log");
  writeFileSync(
    join(dir, "npx"),
    `#!/usr/bin/env bash
if [ -n "$EXPECTED_URL" ]; then
  [ "$DATABASE_URL" = "$EXPECTED_URL" ] && [ "$DATABASE_URL_UNPOOLED" = "$EXPECTED_SESSION" ] || exit 3
  echo "$*" >> "${log}"
  if [ "$1" = "prisma" ] && [ "$MIKADO_BACKEND" = "supabase" ]; then
    echo "$DATABASE_URL"
    echo "$DATABASE_URL_UNPOOLED" >&2
  fi
else
  echo "$* | $DATABASE_URL_UNPOOLED" >> "${log}"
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

test("préversion sans base PREVIEW ou sur la base de production : refus", () => {
  assert.equal(run({ VERCEL_ENV: "preview", DATABASE_URL: "postgres://prod" }).status, 1);

  const same = run({
    VERCEL_ENV: "preview",
    DATABASE_URL: "postgres://prod",
    PREVIEW_DATABASE_URL: "postgres://prod",
    PREVIEW_DATABASE_URL_UNPOOLED: "postgres://test",
  });

  assert.equal(same.status, 1);
  assert.match(same.err, /mal configurée|aussi la base/);
  assert.deepEqual(same.steps, []);
});

test("construction en échec : aucune migration", () => {
  const r = run({ VERCEL_ENV: "production", DATABASE_URL: "postgres://prod" }, true);
  assert.notEqual(r.status, 0);
  assert.ok(!r.steps.some((s) => s.startsWith("prisma migrate")));
});

test("production : construction puis migration ; préversion : base de test seulement", () => {
  const prod = run({ VERCEL_ENV: "production", DATABASE_URL: "postgres://prod" });
  assert.equal(prod.status, 0);
  assert.deepEqual(prod.steps.map((s) => s.split(" | ")[0]), ["prisma generate", "react-router build", "prisma migrate deploy"]);

  const prev = run({
    VERCEL_ENV: "preview",
    DATABASE_URL: "postgres://prod",
    PREVIEW_DATABASE_URL: "postgres://test",
    PREVIEW_DATABASE_URL_UNPOOLED: "postgres://test-direct",
  });

  assert.equal(prev.status, 0);
  assert.ok(prev.steps.every((s) => s.endsWith("| postgres://test-direct")));
  const dev = run({ VERCEL_ENV: "development", DATABASE_URL: "postgres://dev" });
  assert.equal(dev.status, 0);
  assert.ok(!dev.steps.some((s) => s.startsWith("prisma migrate")));
});

const marketplace = {
  VERCEL_ENV: "production",
  SUPABASE_URL: "https://mikado.supabase.co",
  SUPABASE_PROJECT_REF: "mikado",
  SUPABASE_SECRET_KEY: "sb_secret_exemple",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_exemple",
  POSTGRES_POOLER_HOST: "aws-0-eu-west-1.pooler.supabase.com",
  POSTGRES_PASSWORD: "exemple@#",
  POSTGRES_URL: "postgresql://supabase",
  POSTGRES_URL_NON_POOLING: "postgresql://supabase-direct",
};

const neon = { DATABASE_URL: "postgresql://neon", DATABASE_URL_UNPOOLED: "postgresql://neon-direct" };
const steps = ["prisma generate", "react-router build", "prisma migrate deploy"];

function expected(ref: string) {
  const base = `postgresql://postgres.${ref}:exemple%40%23@${marketplace.POSTGRES_POOLER_HOST}`;

  return {
    EXPECTED_URL: `${base}:6543/postgres?sslmode=require&pgbouncer=true`,
    EXPECTED_SESSION: `${base}:5432/postgres?sslmode=require`,
  };
}

test("l’installation Marketplace seule ne migre jamais la cible Supabase", () => {
  assert.equal(run(marketplace).status, 1);

  const result = run({
    ...marketplace, ...neon, EXPECTED_URL: neon.DATABASE_URL, EXPECTED_SESSION: neon.DATABASE_URL_UNPOOLED,
  });

  assert.equal(result.status, 0);
  assert.deepEqual(result.steps, steps);
});

test("la bascule transmet le pooler à chaque commande et interdit la migration après un échec", () => {
  const env = { ...marketplace, ...neon, MIKADO_BACKEND: "supabase", ...expected("mikado") };
  const result = run(env);
  assert.equal(result.status, 0);
  assert.deepEqual(result.steps, steps);
  assert.doesNotMatch(result.err + result.out, /exemple|postgresql:|sb_secret/);
  const failure = run(env, true);
  assert.equal(failure.status, 2);
  assert.deepEqual(failure.steps, steps.slice(0, 2));
  const mismatch = run({ ...env, SUPABASE_PROJECT_REF: "autre" });
  assert.notEqual(mismatch.status, 0);
  assert.deepEqual(mismatch.steps, []);
  assert.doesNotMatch(mismatch.err + mismatch.out, /exemple|postgresql:|sb_secret/);
});

test("la préversion Marketplace exige son propre projet et ses propres identifiants", () => {
  const env = {
    ...marketplace, ...neon, VERCEL_ENV: "preview",
    PREVIEW_MIKADO_BACKEND: "supabase", APP_DEMO_MODE: "true", MAIL_SIMULATE: "true",
    PREVIEW_POSTGRES_PASSWORD: "ancienne-base", PREVIEW_DATABASE_URL: "postgresql://ancienne-base",
    BETA_SUPABASE_URL: "https://demo.supabase.co", BETA_SUPABASE_PROJECT_REF: "demo",
    BETA_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo", BETA_SUPABASE_SECRET_KEY: "sb_secret_demo",
    BETA_POSTGRES_POOLER_HOST: marketplace.POSTGRES_POOLER_HOST,
    ...expected("demo"),
  };

  assert.notEqual(run(env).status, 0);
  const valid = { ...env, BETA_POSTGRES_PASSWORD: marketplace.POSTGRES_PASSWORD };
  assert.deepEqual(run(valid).steps, steps);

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
    VERCEL_ENV: "production", MIKADO_BACKEND: "supabase",
    SUPABASE_URL: marketplace.SUPABASE_URL, SUPABASE_SECRET_KEY: marketplace.SUPABASE_SECRET_KEY,
    SUPABASE_PUBLISHABLE_KEY: marketplace.SUPABASE_PUBLISHABLE_KEY,
    ...urls, DATABASE_URL: urls.EXPECTED_URL, DATABASE_URL_UNPOOLED: urls.EXPECTED_SESSION,
  });

  assert.equal(manual.status, 0);
  assert.deepEqual(manual.steps, steps);
  assert.doesNotMatch(manual.out + manual.err, /exemple|postgresql:|sb_secret/);
});
