import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { type Prisma, PrismaClient } from "@prisma/client";
import { supabaseConfig, supabaseDatabaseUrls } from "../app/services/supabase-config.server";
import { ensurePrivateBucket } from "../app/services/object-storage.server";
import { inspectPreview } from "./supabase-preflight";
import { checkPrivateProject } from "./migrate-identities";

const invalid = () => Error("Initialisation de préversion refusée.");
type Environment = Readonly<NodeJS.ProcessEnv>;

function previewProject(env: Environment) {
  if (env.VERCEL !== "1" || env.VERCEL_ENV !== "preview" || !env.SESSION_SECRET?.trim() ||
      env.PREVIEW_MIKADO_BACKEND !== "supabase" || !env.BETA_SUPABASE_PROJECT_REF ||
      !env.BETA_POSTGRES_POOLER_HOST || env.APP_DEMO_MODE !== "true" || env.MAIL_SIMULATE !== "true")
    throw invalid();
  supabaseDatabaseUrls(env);
  return env.BETA_SUPABASE_PROJECT_REF.trim();
}

export function previewStage(env: Environment) {
  previewProject(env);
  const [stage, commit, ...extra] = (env.MIKADO_PREVIEW_MIGRATION || "").split("/");
  if (env.VERCEL_GIT_COMMIT_REF !== "main" || !commit || !/^[0-9a-f]{40}$/.test(commit) ||
      commit !== env.VERCEL_GIT_COMMIT_SHA || extra.length || (stage !== "init" && stage !== "resume"))
    throw invalid();
  return stage;
}

// Les migrations installent la grille tarifaire. Toutes les tables métier doivent
// rester vides, y compris si Prisma ne s'est exécuté qu'en partie.
export async function assertEmptyPreview(db: Prisma.TransactionClient) {
  await db.$executeRaw`DO $$
    DECLARE relation name; occupied boolean;
    BEGIN
      FOR relation IN SELECT relname FROM pg_class
        WHERE relnamespace = current_schema()::regnamespace AND relkind IN ('r','p','f','m')
          AND relname NOT IN ('_prisma_migrations','ArchitectClass')
      LOOP
        EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I)', current_schema(), relation) INTO occupied;
        IF occupied THEN RAISE EXCEPTION 'MIKADO_PREVIEW_OCCUPIED'; END IF;
      END LOOP;
    END $$`;
}

type Receipt = { project: string; sha: string; ready: boolean; restricted: boolean };

export function verifyPreviewReceipt(row: Receipt | undefined, project: string, pendingSha?: string) {
  if (!row?.restricted || row.project !== project || !/^[0-9a-f]{40}$/.test(row.sha) ||
      (pendingSha === undefined ? !row.ready : row.ready || row.sha !== pendingSha)) throw invalid();
}

async function checkReceipt(db: Prisma.TransactionClient, project: string, pendingSha?: string) {
  const [row] = await db.$queryRaw<Receipt[]>`
    SELECT project, sha, ready, NOT EXISTS (SELECT FROM auth.users)
      AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
        AND (has_schema_privilege(oid, 'mikado_transfer', 'USAGE,CREATE') OR
          has_table_privilege(oid,'mikado_transfer.preview','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
      AND NOT EXISTS (SELECT FROM pg_class c CROSS JOIN pg_roles r
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
          AND r.rolname IN ('anon','authenticated') AND has_sequence_privilege(r.oid,c.oid,'USAGE,SELECT,UPDATE'))
      AND NOT EXISTS (SELECT FROM pg_proc p CROSS JOIN pg_roles r
        WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('referral_credit_frozen','referral_statement_frozen')
          AND r.rolname IN ('anon','authenticated') AND has_function_privilege(r.oid,p.oid,'EXECUTE'))
      AS restricted FROM mikado_transfer.preview`;
  verifyPreviewReceipt(row, project, pendingSha);
  if (pendingSha === undefined) return;
  const [storage] = await db.$queryRaw<{ clean: boolean }[]>`
    SELECT NOT EXISTS (SELECT FROM storage.objects)
      AND NOT EXISTS (SELECT FROM storage.buckets WHERE id <> ${supabaseConfig().bucket} OR public IS NOT FALSE)
      AS clean`;
  if (!storage?.clean) throw invalid();
  await assertEmptyPreview(db);
}

async function prepare(db: Prisma.TransactionClient, project: string, sha: string, init: boolean) {
  if (init) {
    // Une base déjà utilisée, y compris la production, ne peut jamais être réinitialisée.
    const [target] = await db.$queryRaw<{ empty: boolean }[]>`
      SELECT NOT EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace
        AND relkind IN ('r','p','f','m','S')) AS empty`;
    if (!target?.empty) throw invalid();
    await db.$executeRaw`CREATE SCHEMA mikado_transfer`;
    await db.$executeRaw`REVOKE ALL ON SCHEMA mikado_transfer FROM PUBLIC, anon, authenticated`;
    await db.$executeRaw`CREATE TABLE mikado_transfer.preview (
      singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
      project text NOT NULL, sha text NOT NULL, ready boolean NOT NULL DEFAULT false)`;
    await db.$executeRaw`REVOKE ALL ON TABLE mikado_transfer.preview FROM PUBLIC, anon, authenticated`;
    await db.$executeRaw`INSERT INTO mikado_transfer.preview (project, sha) VALUES (${project}, ${sha})`;
  }
  await checkReceipt(db, project, sha);
  await db.$executeRaw`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated`;
  await db.$executeRaw`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated`;
  // PostgreSQL accorde EXECUTE à PUBLIC au niveau global pour les nouvelles fonctions.
  await db.$executeRaw`ALTER DEFAULT PRIVILEGES REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated`;
  await db.$executeRaw`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated`;
}

let step = "autorisation";
async function run() {
  const env = process.env;
  const active = process.argv[2] === "--active";
  const validate = process.argv[2] === "--validate";
  if (process.argv.length !== (active || validate ? 3 : 2) ||
      (active && (env.MIKADO_PREVIEW_MIGRATION || "off") !== "off")) throw invalid();
  const project = previewProject(env);
  const stage = active ? null : previewStage(env);
  if (validate) return;
  const urls = supabaseDatabaseUrls(env);
  const db = new PrismaClient({ datasourceUrl: urls.DATABASE_URL_UNPOOLED });
  const pooled = new PrismaClient({ datasourceUrl: urls.DATABASE_URL });
  try {
    if (active) {
      step = "reçu de préversion";
      await checkReceipt(db, project);
      await checkPrivateProject(db);
      await ensurePrivateBucket(false);
      return;
    }
    const sha = env.VERCEL_GIT_COMMIT_SHA;
    step = "projet Supabase de test";
    if (!sha || !await inspectPreview(stage === "init")) throw invalid();
    step = "préparation du schéma privé";
    await db.$transaction((tx) => prepare(tx, project, sha, stage === "init"));

    step = "migrations Prisma";
    for (const command of ["deploy", "status"]) {
      const result = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", command], {
        env: { ...env, ...urls }, stdio: "ignore",
      });
      if (result.status !== 0) throw invalid();
    }
    step = "droits et données de démonstration";
    await checkPrivateProject(db);
    if (await pooled.user.count() || await pooled.quote.count() || await pooled.revision.count() ||
        await pooled.architectClass.count() !== 5) throw invalid();
    await ensurePrivateBucket(true);
    step = "validation finale de la préversion";
    await db.$transaction(async (tx) => {
      await checkReceipt(tx, project, sha);
      if (await tx.$executeRaw`UPDATE mikado_transfer.preview SET ready = true
        WHERE project = ${project} AND sha = ${sha} AND NOT ready` !== 1) throw invalid();
    });
    console.log("MIKADO_PREVIEW verified", JSON.stringify({ quotes: 0, revisions: 0, users: 0 }));
  } finally {
    await Promise.all([db.$disconnect(), pooled.$disconnect()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(() => {
    console.error("MIKADO_PREVIEW interrompu", step);
    process.exitCode = 1;
  });
}
