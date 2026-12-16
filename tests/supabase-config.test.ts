import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { assertSupabaseTarget, supabaseDatabaseUrls, supabaseEnabled } from "../app/services/supabase-config.server";

const direct = "postgresql://postgres:exemple@db.mikado.supabase.co:5432/postgres?sslmode=require";
const pool = "postgresql://postgres.mikado:exemple@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true";

const settings = {
  MIKADO_BACKEND: "supabase", DATABASE_URL: pool, DATABASE_URL_UNPOOLED: direct,
  SUPABASE_URL: "https://mikado.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_exemple",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_exemple",
};

const marketplace = {
  ...settings,
  VERCEL_ENV: "production",
  SUPABASE_PROJECT_REF: "mikado",
  POSTGRES_HOST: "db.mikado.supabase.co",
  POSTGRES_POOLER_HOST: "aws-0-eu-west-1.pooler.supabase.com",
  POSTGRES_USER: "postgres",
  POSTGRES_DATABASE: "postgres",
  POSTGRES_PASSWORD: "exemple@#:%2F /?+",
  DATABASE_URL: "postgresql://ancien-pooler.neon.tech/neondb",
  DATABASE_URL_UNPOOLED: "postgresql://ancien.neon.tech/neondb",
};

test("pas de bascule implicite, de cible mélangée, de connexion sans TLS ou de pool de transaction en migration", () => {
  process.env.VERCEL_ENV = "production";
  delete process.env.MIKADO_BACKEND;
  assert.equal(supabaseEnabled(), false);
  process.env.MIKADO_BACKEND = "erreur";
  assert.throws(supabaseEnabled);
  Object.assign(process.env, settings);
  assert.equal(assertSupabaseTarget(), direct);

  for (const url of [pool.replace(".mikado", ".autre"), pool.replace("&pgbouncer=true", ""), direct.replace("db.", "db.autre."),
    direct.replace("require", "disable"), direct + "&schema=prive", direct + "&host=autre", direct + "&sslmode=disable"]) {
    process.env.DATABASE_URL = url;
    assert.throws(assertSupabaseTarget, (e) => !String(e).includes("exemple"));
  }

  process.env.DATABASE_URL = pool;
  process.env.DATABASE_URL_UNPOOLED = pool;
  assert.throws(assertSupabaseTarget);
  const session = pool.replace("6543", "5432").replace("&pgbouncer=true", "");
  process.env.DATABASE_URL_UNPOOLED = session;
  assert.equal(assertSupabaseTarget(), session);
});

test("une préversion n’hérite ni du projet ni des clés de production", () => {
  Object.assign(process.env, settings);
  process.env.VERCEL_ENV = "preview";
  process.env.PREVIEW_MIKADO_BACKEND = "supabase";
  delete process.env.PREVIEW_SUPABASE_URL;
  assert.throws(assertSupabaseTarget);

  for (const [key, value] of Object.entries(settings)) process.env["PREVIEW_" + key] = value;
  assert.throws(assertSupabaseTarget);

  for (const [key, value] of Object.entries(settings))
    process.env["PREVIEW_" + key] = value.replace("mikado", "demo").replace("exemple", "test");
  assert.match(assertSupabaseTarget(), /db\.demo\./);
});

test("les URL Prisma du Marketplace ciblent les deux ports du même pooler sans modifier les variables fournies", () => {
  const env = Object.freeze({ ...marketplace });
  const urls = supabaseDatabaseUrls(env);
  const transaction = new URL(urls.DATABASE_URL);
  const session = new URL(urls.DATABASE_URL_UNPOOLED);

  for (const url of [transaction, session]) {
    assert.equal(url.hostname, env.POSTGRES_POOLER_HOST);
    assert.equal(url.username, "postgres.mikado");
    assert.equal(decodeURIComponent(url.password), env.POSTGRES_PASSWORD);
    assert.equal(url.pathname, "/postgres");
    assert.equal(url.searchParams.get("sslmode"), "require");
  }

  assert.equal(transaction.port, "6543");
  assert.equal(transaction.searchParams.get("pgbouncer"), "true");
  assert.equal(session.port, "5432");
  assert.equal(session.searchParams.has("pgbouncer"), false);
  assert.deepEqual(supabaseDatabaseUrls(settings), { DATABASE_URL: pool, DATABASE_URL_UNPOOLED: direct });
});

test("le Marketplace refuse un projet mélangé ou un pooler incomplet sans révéler le mot de passe", () => {
  for (const override of [
    { MIKADO_BACKEND: "postgres" }, { SUPABASE_PROJECT_REF: "autre" }, { SUPABASE_PROJECT_REF: "" },
    { POSTGRES_USER: "postgres.autre" }, { POSTGRES_DATABASE: "autre" },
    { POSTGRES_HOST: "db.autre.supabase.co" }, { POSTGRES_PASSWORD: "" },
    { POSTGRES_POOLER_HOST: "" }, { POSTGRES_POOLER_HOST: "autre.test" },
    { POSTGRES_POOLER_HOST: "autre.test/abc.pooler.supabase.com" },
  ]) {
    const env = { ...marketplace, DATABASE_URL: pool, DATABASE_URL_UNPOOLED: direct, ...override };
    assert.throws(() => supabaseDatabaseUrls(env), (error) => !String(error).includes("exemple"));
  }
});

test("l’import du client Prisma garde Neon jusqu’à l’activation explicite du Marketplace", () => {
  for (const mode of ["", "postgres", "supabase"]) {
    const expected = mode === "supabase" ? supabaseDatabaseUrls(marketplace) : marketplace;

    const env = {
      ...marketplace, MIKADO_BACKEND: mode,
      EXPECTED_URL: expected.DATABASE_URL, EXPECTED_SESSION: expected.DATABASE_URL_UNPOOLED,
    };

    const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", `
      import { withWakeTimeout } from "./app/db.server.ts";
      if (process.env.DATABASE_URL !== withWakeTimeout(process.env.EXPECTED_URL) ||
          process.env.DATABASE_URL_UNPOOLED !== process.env.EXPECTED_SESSION) process.exitCode = 1;
    `], { env, encoding: "utf8" });

    assert.equal(result.status, 0);
    assert.doesNotMatch(result.stdout + result.stderr, /exemple|neon\.tech/);
  }
});
