import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { context, isDemo } from "../app/services/context.server";
import { assertSupabaseTarget, supabaseConfig, supabaseDatabaseUrls, supabaseEnabled } from "../app/services/supabase-config.server";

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

const preview = {
  VERCEL_ENV: "preview", APP_DEMO_MODE: "true", MAIL_SIMULATE: "true", PREVIEW_MIKADO_BACKEND: "supabase",
  BETA_SUPABASE_URL: "https://demo.supabase.co", BETA_SUPABASE_PROJECT_REF: "demo",
  BETA_SUPABASE_SECRET_KEY: "sb_secret_demo", BETA_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo",
  BETA_POSTGRES_POOLER_HOST: marketplace.POSTGRES_POOLER_HOST, BETA_POSTGRES_PASSWORD: "test+! ",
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

test("les URL manuelles PREVIEW restent isolées de la production et de PREVIEW_POSTGRES", () => {
  const env = {
    ...settings, VERCEL_ENV: "preview", APP_DEMO_MODE: "true", MAIL_SIMULATE: "true",
    PREVIEW_MIKADO_BACKEND: "supabase", PREVIEW_POSTGRES_POOLER_HOST: "ancien.neon.tech",
    PREVIEW_SUPABASE_PROJECT_REF: "demo", PREVIEW_POSTGRES_PASSWORD: "ancien",
  };
  assert.throws(() => supabaseDatabaseUrls(env));

  const manual = {
    ...env, PREVIEW_SUPABASE_URL: preview.BETA_SUPABASE_URL,
    PREVIEW_SUPABASE_SECRET_KEY: preview.BETA_SUPABASE_SECRET_KEY,
    PREVIEW_SUPABASE_PUBLISHABLE_KEY: preview.BETA_SUPABASE_PUBLISHABLE_KEY,
    PREVIEW_DATABASE_URL: pool.replace("mikado", "demo"),
    PREVIEW_DATABASE_URL_UNPOOLED: direct.replace("mikado", "demo"),
  };
  assert.match(supabaseDatabaseUrls(manual).DATABASE_URL_UNPOOLED, /db\.demo\./);
  assert.throws(() => supabaseDatabaseUrls({ ...manual, PREVIEW_DATABASE_URL: pool }));
  assert.throws(() => supabaseDatabaseUrls({ ...manual, BETA_SUPABASE_URL: preview.BETA_SUPABASE_URL }));
});

test("la préversion Marketplace utilise exclusivement BETA pour la base, Auth et Storage", () => {
  const env = {
    ...marketplace, ...preview, PREVIEW_DATABASE_URL: marketplace.DATABASE_URL,
    PREVIEW_DATABASE_URL_UNPOOLED: marketplace.DATABASE_URL_UNPOOLED,
    PREVIEW_POSTGRES_HOST: "ancien.neon.tech", PREVIEW_POSTGRES_PASSWORD: "ancien",
    PREVIEW_SUPABASE_SECRET_KEY: "ancien", SUPABASE_BUCKET: "production",
  };
  assert.equal(supabaseEnabled({ ...env, PREVIEW_MIKADO_BACKEND: "" }), false);
  assert.deepEqual(supabaseConfig(env), {
    url: preview.BETA_SUPABASE_URL, secretKey: preview.BETA_SUPABASE_SECRET_KEY,
    publishableKey: preview.BETA_SUPABASE_PUBLISHABLE_KEY, bucket: "mikado-prive",
  });
  const urls = supabaseDatabaseUrls(env);
  assert.deepEqual(urls, supabaseDatabaseUrls(preview));
  for (const raw of Object.values(urls)) {
    const url = new URL(raw);
    assert.equal(url.username, "postgres.demo");
    assert.equal(decodeURIComponent(url.password), preview.BETA_POSTGRES_PASSWORD);
  }
  for (const override of [
    { APP_DEMO_MODE: "" }, { MAIL_SIMULATE: "false" }, { BETA_POSTGRES_POOLER_HOST: "" },
    { BETA_POSTGRES_PASSWORD: "" }, { BETA_SUPABASE_SECRET_KEY: "" },
    { BETA_SUPABASE_SECRET_KEY: marketplace.SUPABASE_SECRET_KEY },
    { BETA_SUPABASE_PUBLISHABLE_KEY: marketplace.SUPABASE_PUBLISHABLE_KEY },
    { BETA_SUPABASE_URL: marketplace.SUPABASE_URL, BETA_SUPABASE_PROJECT_REF: "mikado" },
  ]) assert.throws(() => supabaseDatabaseUrls({ ...env, ...override }));
  assert.deepEqual(supabaseDatabaseUrls({ ...env, VERCEL_ENV: "production" }), supabaseDatabaseUrls(marketplace));
});

test("la démo Supabase fonctionne sans Neon, refuse une cible incomplète et reste interdite en production", async (t) => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...preview, NODE_ENV: "production" };
  const request = new Request("https://mikado-preview.vercel.app/app");
  const demo = await context(request);
  assert.equal(demo.demo, true);
  assert.equal(demo.shop, "demo.local");
  await assert.rejects(() => context(new Request(request, { method: "POST" })),
    (error) => error instanceof Response && error.status === 403);
  process.env.PREVIEW_DATABASE_URL = marketplace.DATABASE_URL;
  delete process.env.BETA_POSTGRES_PASSWORD;
  assert.throws(isDemo);
  delete process.env.PREVIEW_MIKADO_BACKEND;
  assert.equal(isDemo(), true);
  delete process.env.PREVIEW_DATABASE_URL;
  assert.throws(isDemo);
  process.env = { ...preview, VERCEL_ENV: "production", NODE_ENV: "production" };
  assert.throws(isDemo);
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

test("Prisma respecte la bascule explicite dans chaque environnement, même sans Neon", () => {
  for (const config of [{ ...marketplace, MIKADO_BACKEND: "" }, { ...marketplace, MIKADO_BACKEND: "postgres" }, marketplace, preview]) {
    const expected = supabaseEnabled(config) ? supabaseDatabaseUrls(config) : marketplace;

    const env = {
      ...config,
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
