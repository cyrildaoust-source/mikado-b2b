import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, X509Certificate } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { migrateLocalPostgres, postgresFailure, restoreList, supabaseRoots } from "../scripts/migrate-postgres";

test("l’archive conserve les données et le journal Prisma sans recréer public", () => {
  const data = "43; 0 124 TABLE DATA public _prisma_migrations neondb_owner\n";
  const toc = "; archive\n1; 2615 2200 SCHEMA - public owner\n" + data;
  const names = ["_prisma_migrations"];
  assert.equal(restoreList(toc, names), data);
  assert.throws(() => restoreList("1; 2615 2200 SCHEMA - public owner", names), /Historique/);
  assert.throws(() => restoreList(toc + "44; 0 125 TABLE DATA auth users owner", names), /inattendu/);
  assert.throws(() => restoreList(toc + "44; 0 125 TABLE public other owner", names), /changé/);
  assert.throws(() => restoreList(toc + "44; 0 125 FUNCTION public other() owner", names), /Fonction/);
});

test("la simulation locale refuse les réseaux et les bases ordinaires", () => {
  assert.throws(() => migrateLocalPostgres("host", "mikado_test_s", "mikado_test_d", true), /socket/);
  assert.throws(() => migrateLocalPostgres("/tmp", "mikado_test_s", "postgres", true), /socket/);
});

test("la commande refuse une source indirecte ou une cible différente sans afficher les secrets", () => {
  const db = "postgresql://postgres:secret-test@db.exemple.supabase.co/postgres?sslmode=require";

  const run = (target: string, args: string[] = []) => spawnSync(process.execPath,
    ["--import", "tsx", "scripts/migrate-postgres.ts", ...args], {
      encoding: "utf8",
      env: {
        PATH: "", MIKADO_BACKEND: "supabase", DATABASE_URL: db, DATABASE_URL_UNPOOLED: target,
        SUPABASE_URL: "https://exemple.supabase.co", SUPABASE_SECRET_KEY: "secret-test",
        SUPABASE_PUBLISHABLE_KEY: "public-test",
        SOURCE_DATABASE_URL: "postgresql://test:secret-test@ep-test-pooler.eu.neon.tech/source",
      },
    });

  const results = [run(db), run(db.replace("exemple", "autre"), ["--apply"]), run(db, ["--force"])];

  for (const result of results) {
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /secret-test/);
  }

  assert.match(results[0].stderr, /Neon/);
  assert.match(results[1].stderr, /Supabase/);
  assert.match(results[2].stderr, /--apply/);
});

const socket = process.env.TEST_MIKADO_PG_SOCKET;

test("copie PostgreSQL locale, vérification des droits et annulation avant validation", { skip: !socket }, () => {
  assert.ok(socket && /^\/[\w./-]+$/.test(socket));
  const port = process.env.TEST_MIKADO_PG_PORT || "5432";
  const prefix = "mikado_test_" + randomBytes(6).toString("hex");
  const source = prefix + "_src", target = prefix + "_dst";
  const anon = target + "_anon", authenticated = target + "_authenticated", inherited = target + "_inherited";
  const migrate = (apply: boolean | "verify" = false) => migrateLocalPostgres(socket, source, target, apply, Number(port));

  function sql(database: string, input: string) {
    const { PATH, LD_LIBRARY_PATH } = process.env;

    const result = spawnSync("psql", ["-XqAtw", "-v", "ON_ERROR_STOP=1"], {
      input, encoding: "utf8",
      env: { PATH, LD_LIBRARY_PATH, PGHOST: socket, PGPORT: port, PGDATABASE: database, PGUSER: "postgres" },
    });

    assert.equal(result.status, 0, result.stderr);

    return result.stdout.trim();
  }

  try {
    sql("postgres", `
      CREATE ROLE ${anon} NOLOGIN; CREATE ROLE ${authenticated} NOLOGIN;
      CREATE ROLE ${inherited} NOLOGIN; GRANT ${inherited} TO ${anon};
      CREATE DATABASE ${source}; CREATE DATABASE ${target};`);
    const migrations = readdirSync("prisma/migrations").sort();

    for (const name of migrations) {
      if (/^\d+_/.test(name)) sql(source, readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8"));
    }

    sql(source, `
      CREATE TABLE _prisma_migrations (finished_at timestamptz, rolled_back_at timestamptz);
      INSERT INTO _prisma_migrations VALUES (now(),NULL),(NULL,NULL);
      CREATE TABLE IF NOT EXISTS "RateCounter" (id text PRIMARY KEY);
      CREATE SCHEMA other; CREATE TABLE other.excluded (id int);
      INSERT INTO "Quote" (shop,title,customer,state,"updatedAt") VALUES ('test','Échantillon','Bruxelles','{}',now());
      INSERT INTO "Revision" ("quoteId",version,state,pdf) VALUES (1,1,'{}',decode('1234abcd','hex'));
      INSERT INTO "AuditLog" (kind) VALUES ('test');
      SELECT setval('"AuditLog_id_seq"', 71);
      GRANT SELECT ON "Quote" TO PUBLIC;`);
    sql(target, `
      CREATE SCHEMA auth; CREATE TABLE auth.reserved (id int);
      CREATE VIEW public.platform AS SELECT 1; GRANT SELECT ON public.platform TO ${anon};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO ${anon}, ${authenticated}, ${inherited};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO ${anon}, ${authenticated};`);
    const empty = "SELECT to_regclass('public._prisma_migrations') IS NULL;";
    assert.throws(() => migrate(true), /migrations de la source/);
    sql(source, "UPDATE _prisma_migrations SET rolled_back_at = now() WHERE finished_at IS NULL;");
    assert.match(migrate(), /lecture seule/);
    assert.equal(sql(target, empty), "t");
    assert.throws(() => migrate(true), /accès aux données privées/);
    assert.equal(sql(target, empty), "t");
    sql(target, `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM ${inherited};`);
    assert.match(migrate(true), /Import vérifié/);
    assert.equal(sql(target, `SELECT count(*) FROM public._prisma_migrations;`), "2");
    assert.equal(sql(target, `SELECT encode(pdf, 'hex') FROM "Revision";`), "1234abcd");
    assert.equal(sql(target, `SELECT nextval('"AuditLog_id_seq"');`), "72");
    assert.equal(sql(source, `SELECT last_value FROM "AuditLog_id_seq";`), "71");
    assert.equal(sql(target, `SELECT to_regclass('other.excluded') IS NULL AND to_regclass('auth.reserved') IS NOT NULL;`), "t");
    assert.equal(sql(target, `SELECT has_table_privilege('${anon}', 'public.platform', 'SELECT');`), "t");
    assert.equal(sql(target, `SELECT has_table_privilege('${anon}', '"Quote"', 'SELECT')
      OR has_table_privilege('${authenticated}', '"Revision"', 'UPDATE')
      OR has_function_privilege('${anon}', 'public.referral_credit_frozen()', 'EXECUTE')
      OR has_sequence_privilege('${anon}', '"AuditLog_id_seq"', 'USAGE');`), "f");
    assert.throws(() => migrate(true), /déjà des tables/);
    assert.equal(sql(target, `SELECT has_schema_privilege('${anon}', 'mikado_transfer', 'USAGE')
      OR has_table_privilege('${authenticated}', 'mikado_transfer.receipt', 'SELECT');`), "f");
    assert.match(migrate("verify"), /inchangée/);
    sql(source, `UPDATE "Quote" SET title = 'Autre';`);
    assert.throws(() => migrate("verify"), /correspond plus/);
    sql(source, `UPDATE "Quote" SET title = 'Échantillon'; SELECT nextval('"AuditLog_id_seq"');`);
    assert.throws(() => migrate("verify"), /correspond plus/);
  } finally {
    sql("postgres", `
      DROP DATABASE IF EXISTS ${source}; DROP DATABASE IF EXISTS ${target};
      DROP ROLE IF EXISTS ${anon}, ${authenticated}, ${inherited};`);
  }
});


test("la cible du transfert accepte l’autorité publique Supabase authentifiée", () => {
  const certs = supabaseRoots().match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  assert.ok(certs && certs.length > 1);
  const certificate = new X509Certificate(certs[certs.length - 1]);
  assert.ok(certificate.ca && certificate.verify(certificate.publicKey));
  assert.equal(certificate.fingerprint256, "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA");
});

test("les diagnostics du transfert restent limités à des catégories fixes", () => {
  assert.equal(postgresFailure("connection to server secret: SSL error: certificate verify failed"), "certificat");
  assert.equal(postgresFailure("server certificate does not match host name secret"), "nom du certificat");
  assert.equal(postgresFailure("FATAL: password authentication failed for user secret"), "authentification");
  assert.equal(postgresFailure("ERROR: permission denied for table secret"), "permissions");
  assert.equal(postgresFailure("line 1: valeur secrète"), "commande");
});
