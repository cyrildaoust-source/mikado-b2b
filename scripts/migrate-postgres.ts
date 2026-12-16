import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { rootCertificates } from "node:tls";
import { closeSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Prisma } from "@prisma/client";
import { assertSupabaseTarget } from "../app/services/supabase-config.server";

type Connection = {
  PGHOST: string;
  PGPORT: string;
  PGDATABASE: string;
  PGUSER: string;
  PGPASSWORD?: string;
  PGSSLMODE?: string;
  PGSSLROOTCERT?: string;
  PGCHANNELBINDING?: string;
};

// https://supabase.com/docs/guides/platform/ssl-enforcement
// Autorité publique de Supabase. L’ajouter uniquement pour le client de destination.
export function supabaseRoots() {
  const pem = readFileSync(new URL("./supabase-prod-ca-2021.crt", import.meta.url), "utf8");
  if (createHash("sha256").update(pem).digest("hex") !== "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7")
    throw Error("Certificat racine Supabase incorrect.");

  return [...rootCertificates, pem].join("\n");
}

// Les diagnostics bruts de libpq peuvent contenir un hôte, un rôle ou une ligne de données.
export function postgresFailure(stderr: string) {
  if (/certificate verify failed|self-signed certificate|unable to get local issuer/i.test(stderr)) return "certificat";
  if (/does not match host name/i.test(stderr)) return "nom du certificat";
  if (/SSL|TLS/i.test(stderr)) return "TLS";
  if (/channel binding/i.test(stderr)) return "liaison du canal";
  if (/authentication|password|tenant or user/i.test(stderr)) return "authentification";
  if (/timeout|timed out/i.test(stderr)) return "délai";
  if (/could not translate host name|name resolution/i.test(stderr)) return "DNS";
  if (/permission denied|must be owner|must be superuser/i.test(stderr)) return "permissions";
  if (/connection refused|connection to server|connection closed/i.test(stderr)) return "connexion";
  if (/MIKADO_DATA_CHANGED/.test(stderr)) return "empreinte";
  if (/MIKADO_PUBLIC_ACCESS/.test(stderr)) return "droits API";

  return "commande";
}

function progress(label: string) {
  if (process.env.VERCEL_ENV === "production" && process.env.MIKADO_MIGRATION)
    console.log("MIKADO_TRANSFER PostgreSQL", label);
}

function remote(raw: string | undefined, source: boolean): Connection {
  if (!raw || !URL.canParse(raw)) throw Error("Adresse de connexion absente ou invalide.");
  const url = new URL(raw);

  if (source && (!["postgresql:", "postgres:"].includes(url.protocol) ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech$/.test(url.hostname) ||
      url.hostname.includes("-pooler.") || url.hash || !url.username || !url.password ||
      ["host", "hostaddr", "user", "port", "password", "service", "dbname", "options"].some((key) => url.searchParams.has(key)) ||
      !/^\/[A-Za-z0-9_-]+$/.test(url.pathname) ||
      url.searchParams.getAll("schema").some((v) => v !== "public") ||
      url.searchParams.getAll("sslmode").some((v) => !["require", "verify-full"].includes(v))))
    throw Error("SOURCE_DATABASE_URL doit viser une connexion Neon directe en TLS et le schéma public.");

  return {
    PGHOST: url.hostname, PGPORT: url.port || "5432", PGDATABASE: url.pathname.slice(1),
    PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
    PGSSLMODE: "verify-full", PGSSLROOTCERT: source ? "system" : process.env.PGSSLROOTCERT || "system",
    PGCHANNELBINDING: source && url.searchParams.get("channel_binding") === "require" ? "require" : "prefer",
  };
}

const psql = ["-XqAtw", "-v", "ON_ERROR_STOP=1"];

function run(tool: string, args: string[], env: NodeJS.ProcessEnv = {}, input?: string) {
  const { PATH, LD_LIBRARY_PATH } = process.env;

  const result = spawnSync(tool, args, {
    env: { PATH, LD_LIBRARY_PATH, LC_ALL: "C", PGCONNECT_TIMEOUT: "20", ...env },
    encoding: "utf8", input,
  });

  if (result.status !== 0) {
    const side = !env.PGHOST ? "client" : env.PGHOST.endsWith(".neon.tech") ? "source" : "destination";
    progress(`${side} ${tool} ${postgresFailure(result.stderr || "")}`);
    if (result.stderr?.includes("MIKADO_PUBLIC_ACCESS")) throw Error("Import annulé. L’API aurait accès aux données privées.");

    if (result.stderr?.includes("MIKADO_DATA_CHANGED")) throw Error("Import annulé. La copie diffère de la source.");
    throw Error(`${tool} a échoué. Vérifiez les outils, les connexions TLS et les permissions.`);
  }

  return result.stdout.trim();
}

function query(db: Connection, sql: string) {
  return run("psql", psql, { ...db }, `BEGIN READ ONLY; ${sql} COMMIT;`);
}

export function restoreList(contents: string, names: string[]) {
  const entries = [];

  for (const line of contents.split("\n")) {
    if (!/^\d+;/.test(line) || /^\d+; \d+ \d+ SCHEMA - public /.test(line)) continue;

    if (!/^\d+; \d+ \d+ (?:TABLE(?: DATA)?|SEQUENCE(?: OWNED BY| SET)?|DEFAULT|INDEX|(?:FK )?CONSTRAINT|TRIGGER|FUNCTION) public /.test(line))
      throw Error("Objet inattendu dans l’archive du schéma public.");
    const relation = line.match(/ (?:TABLE|SEQUENCE) public (\S+) /);

    if (relation && !names.includes(relation[1])) throw Error("La liste des tables et séquences a changé.");

    if (line.includes(" FUNCTION public ") && !/ FUNCTION public referral_(?:credit|statement)_frozen\(\) /.test(line))
      throw Error("Fonction étrangère à Mikado dans le schéma public.");
    entries.push(line);
  }

  if (!entries.some((line) => / TABLE DATA public _prisma_migrations /.test(line)))
    throw Error("Historique des migrations absent de l’archive.");

  return entries.join("\n") + "\n";
}

// pg_restore 18 émet ce réglage même pour une base PostgreSQL 16 où il n’existe pas.
function adaptHeader(file: string) {
  const fd = openSync(file, "r+");

  try {
    const header = Buffer.alloc(1024);
    readSync(fd, header);
    const start = header.indexOf("\nSET transaction_timeout = 0;\n");

    if (start >= 0) writeSync(fd, Buffer.from("--"), 0, 2, start + 1);
  } finally {
    closeSync(fd);
  }
}

function inventory(source: Connection) {
  const tables: string[] = [], sequences: string[] = [];

  const names = query(source, `
    SELECT relkind, relname FROM pg_class WHERE relnamespace = 'public'::regnamespace
      AND relkind IN ('r','p','f','S') ORDER BY relname COLLATE "C";`);

  for (const line of names.split("\n")) {
    if (!/^[rS]\|[A-Za-z_][A-Za-z0-9_]*$/.test(line)) throw Error("Schéma source incompatible.");
    (line.startsWith("S") ? sequences : tables).push(line.slice(2));
  }

  const required = ["_prisma_migrations", ...Object.values(Prisma.ModelName)].filter((name) => name !== "RateCounter");

  if (required.some((name) => !tables.includes(name)) ||
      tables.some((name) => !required.includes(name) && name !== "RateCounter") ||
      query(source, `SELECT count(*) > 0 AND bool_and(finished_at IS NOT NULL)
        FROM public._prisma_migrations WHERE rolled_back_at IS NULL;`) !== "t")
    throw Error("Les tables ou les migrations de la source ne correspondent pas à Mikado.");

  return { tables, sequences };
}

const canonical = "SET TIME ZONE 'UTC'; SET DateStyle TO 'ISO'; SET bytea_output = 'hex'; SET extra_float_digits = 3;";

function fingerprint(tables: string[], sequences: string[]) {
  const parts = [
    ...tables.map((name) => `(SELECT '${name}:' || count(*) || ':' ||
      encode(sha256(coalesce(string_agg(h, ''::bytea ORDER BY h), ''::bytea)), 'hex')
      FROM (SELECT sha256(convert_to(row_to_json(r)::text, 'UTF8')) h FROM public."${name}" r) rows)`),
    ...sequences.map((name) => `(SELECT '${name}:' || last_value || ':' || is_called FROM public."${name}")`),
  ];

  return `SELECT encode(sha256(convert_to(array_to_string(ARRAY[${parts.join(",")}], '|'), 'UTF8')), 'hex')`;
}

// Le reçu privé est créé dans la transaction de restauration. Une reprise ne
// peut donc viser qu’une copie validée de la source, restée inchangée depuis.
function verifyReceipt(source: Connection, target: Connection) {
  const { tables, sequences } = inventory(source);
  const digest = query(source, `${canonical} ${fingerprint(tables, sequences)};`);
  const receipt = query(target, "SELECT digest FROM mikado_transfer.receipt;");

  if (!/^[a-f0-9]{64}$/.test(digest) || digest !== receipt)
    throw Error("La source ne correspond plus à la copie.");
}

function migrate(source: Connection, target: Connection, apply: boolean, prefix = "", managed = false) {
  for (const tool of ["pg_dump", "pg_restore", "psql"]) {
    const version = run(tool, ["--version"]).match(/PostgreSQL\) (\d+)/);

    if (!version || Number(version[1]) < 18) throw Error(`${tool} 18 ou ultérieur est requis.`);
  }

  const roles = [prefix + "anon", prefix + "authenticated"];
  const grantees = "PUBLIC, " + roles.join(", ");

  const available = `has_schema_privilege('public','CREATE') AND has_schema_privilege('public','USAGE')
    AND current_setting('server_encoding') = 'UTF8'
    AND (SELECT count(*) FROM pg_roles WHERE rolname IN ('${roles.join("','")}')) = 2
    AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p','f'))`;

  progress("accès à la destination");
  if (query(target, `SELECT ${available};`) !== "t")
    throw Error("Cible incompatible ou schéma public contenant déjà des tables. Import refusé.");
  progress("inventaire de la source");
  const { tables, sequences } = inventory(source);
  const digest = fingerprint(tables, sequences);
  const snapshot = () => query(source, `${canonical} ${digest};`);
  progress("empreinte de la source");
  const expected = snapshot();

  if (!/^[a-f0-9]{64}$/.test(expected)) throw Error("Empreinte de la source invalide.");
  const report = `${tables.length} tables et ${sequences.length} séquences`;

  if (!apply) return `Simulation en lecture seule. ${report}. Suspendez les écritures avant --apply.`;

  const dir = mkdtempSync(join(tmpdir(), "mikado-pg-"));

  try {
    const archive = join(dir, "public.dump"), list = join(dir, "restore.list"), sql = join(dir, "restore.sql");
    const before = join(dir, "before.sql"), after = join(dir, "after.sql");
    const options = ["--no-owner", "--no-privileges", "--no-comments", "--no-security-labels", "--no-tablespaces"];

    for (const file of [archive, sql]) writeFileSync(file, "", { mode: 0o600, flag: "wx" });
    progress("export de la source");
    run("pg_dump", [...options, "-w", "-Fc", "--schema=public", "--no-publications", "--no-subscriptions", "-f", archive],
      { ...source, PGOPTIONS: "-c default_transaction_read_only=on" });
    const toc = restoreList(run("pg_restore", ["--list", archive]), [...tables, ...sequences]);

    if (!["credit", "statement"].every((name) => toc.includes(` FUNCTION public referral_${name}_frozen() `)))
      throw Error("Fonctions de protection du parrainage absentes de l’archive.");
    writeFileSync(list, toc, { mode: 0o600 });
    run("pg_restore", [...options, "--exit-on-error", "-L", list, "-f", sql, archive]);
    adaptHeader(sql);

    if (snapshot() !== expected) throw Error("La source a changé pendant la copie. Suspendez les écritures.");
    writeFileSync(before, `
      DO $$ BEGIN IF NOT (${available}) THEN RAISE EXCEPTION 'Cible occupée'; END IF; END $$;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM ${grantees};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ${grantees};`, { mode: 0o600 });

    const revoke = (type: string, names: string[]) => names.length
      ? `REVOKE ALL ON ${type} ${names.map((n) => `public."${n}"`).join(",")} FROM ${grantees};` : "";

    writeFileSync(after, `
      ${revoke("TABLE", tables)}
      ${revoke("SEQUENCE", sequences)}
      REVOKE ALL ON FUNCTION public.referral_credit_frozen(), public.referral_statement_frozen() FROM ${grantees};
      ${canonical}
      DO $$ BEGIN
        IF EXISTS (
          SELECT FROM pg_class c CROSS JOIN pg_roles r
          WHERE c.relnamespace = 'public'::regnamespace AND r.rolname IN ('${roles.join("','")}')
          AND c.relname IN ('${[...tables, ...sequences].join("','")}')
          AND CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE')
            ELSE has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
              OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') END
        ) THEN RAISE EXCEPTION 'MIKADO_PUBLIC_ACCESS'; END IF;
        IF (${digest}) IS DISTINCT FROM '${expected}' THEN RAISE EXCEPTION 'MIKADO_DATA_CHANGED'; END IF;
      END $$;
      ${managed ? `
        CREATE SCHEMA mikado_transfer;
        REVOKE ALL ON SCHEMA mikado_transfer FROM ${grantees};
        CREATE TABLE mikado_transfer.receipt (digest text NOT NULL);
        REVOKE ALL ON TABLE mikado_transfer.receipt FROM ${grantees};
        INSERT INTO mikado_transfer.receipt VALUES ('${expected}');` : ""}`, { mode: 0o600 });
    progress("restauration en transaction");
    run("psql", [...psql, "--single-transaction", "-f", before, "-f", sql, "-f", after], { ...target });

    return `Import vérifié. ${report}. Les écritures sur la source doivent rester suspendues jusqu’à la bascule.`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function transferDatabase(sourceUrl: string, phase: "dry-run" | "copy" | "verify") {
  if (process.env.VERCEL_ENV !== "production") throw Error("Hors production.");
  progress("validation des connexions");
  const source = remote(sourceUrl, true);
  const target = remote(assertSupabaseTarget(), false);
  const dir = mkdtempSync(join(tmpdir(), "mikado-ca-"));

  try {
    if (!process.env.PGSSLROOTCERT) {
      target.PGSSLROOTCERT = join(dir, "supabase.pem");
      writeFileSync(target.PGSSLROOTCERT, supabaseRoots(), { mode: 0o600, flag: "wx" });
    }
    progress("clients et certificats");
    if (phase === "verify") return verifyReceipt(source, target);
    return migrate(source, target, phase === "copy", "", true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function migrateLocalPostgres(socket: string, source: string, target: string, apply: boolean | "verify" = false, port = 5432) {
  if (!/^\/[\w./-]+$/.test(socket) || ![source, target].every((db) => /^mikado_test_[a-z0-9_]{1,30}$/.test(db)))
    throw Error("Simulation réservée aux bases de test sur socket Unix local.");
  const local = { PGHOST: socket, PGPORT: String(port), PGUSER: "postgres" };

  const from = { ...local, PGDATABASE: source }, to = { ...local, PGDATABASE: target };

  if (apply === "verify") {
    verifyReceipt(from, to);

    return "Source inchangée.";
  }

  return migrate(from, to, apply, target + "_", true);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);

    if (args.length > 1 || (args.length === 1 && args[0] !== "--apply"))
      throw Error("Seule l’option --apply est acceptée.");

    if (process.env.VERCEL_ENV === "preview") throw Error("Import interdit en préversion.");
    const direct = assertSupabaseTarget();
    console.log(migrate(remote(process.env.SOURCE_DATABASE_URL, true), remote(direct, false), args[0] === "--apply"));
  } catch (error) {
    console.error(error instanceof Error && error.constructor === Error ? error.message : "Configuration de migration invalide.");
    process.exitCode = 1;
  }
}
