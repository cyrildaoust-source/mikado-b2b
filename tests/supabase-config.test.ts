import assert from "node:assert/strict";
import test from "node:test";
import { assertSupabaseTarget, supabaseEnabled } from "../app/services/supabase-config.server";

const direct = "postgresql://postgres:exemple@db.mikado.supabase.co:5432/postgres?sslmode=require";
const pool = "postgresql://postgres.mikado:exemple@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true";
const settings = {
  MIKADO_BACKEND: "supabase", DATABASE_URL: pool, DATABASE_URL_UNPOOLED: direct,
  SUPABASE_URL: "https://mikado.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_exemple",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_exemple",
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
