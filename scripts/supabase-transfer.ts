import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";
import { supabaseDatabaseUrls } from "../app/services/supabase-config.server";
import { inspectTarget } from "./supabase-preflight";
import { transferDatabase } from "./migrate-postgres";
import { migrateIdentities, checkProject } from "./migrate-identities";
import { migrateField, storageFields } from "./migrate-storage";
import { ensurePrivateBucket } from "../app/services/object-storage.server";

type Stage = "freeze" | "copy" | "resume";
const invalid = () => Error("Transfert non autorisé pour ce déploiement.");

// Autorisation valable pour un seul commit, une seule source et une seule étape.
export function transferStage(env: Readonly<NodeJS.ProcessEnv>): Stage {
  const [stage, project, commit, ...extra] = (env.MIKADO_MIGRATION || "").split("/");
  if (env.VERCEL !== "1" || env.VERCEL_ENV !== "production" || env.VERCEL_GIT_COMMIT_REF !== "main" ||
      !project || project !== env.DATABASE_NEON_PROJECT_ID || !/^[0-9a-f]{40}$/.test(commit || "") ||
      commit !== env.VERCEL_GIT_COMMIT_SHA || extra.length ||
      !env.SUPABASE_PROJECT_REF || !env.POSTGRES_POOLER_HOST || !env.DATABASE_URL_UNPOOLED ||
      !env.DATABASE_URL || !env.SESSION_SECRET || env.APP_DEMO_MODE === "true") throw invalid();
  if (stage === "freeze" && (!env.MIKADO_BACKEND || env.MIKADO_BACKEND === "postgres")) return stage;
  if ((stage === "copy" || stage === "resume") && env.MIKADO_BACKEND === "supabase") return stage;
  throw invalid();
}

async function ensureFrozen() {
  const response = await fetch("https://pro.mikadodeco.be/health", {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
  });
  await response.body?.cancel();
  if (response.status !== 503 || response.headers.get("x-mikado-maintenance") !== process.env.VERCEL_GIT_COMMIT_SHA)
    throw invalid();
}

async function sourceCounts(url: string) {
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    const email = (process.env.ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL)?.trim().toLowerCase();
    if (!email || !(await db.user.count({ where: { email, role: "admin", active: true, passwordHash: { not: null } } })) ||
        await db.user.count({ where: { supabaseId: { not: null } } })) throw invalid();
    const counts = {
      accounts: await db.user.count({ where: { passwordHash: { not: null } } }),
      quotes: await db.quote.count(),
      revisions: await db.revision.count(),
      remoteLinks: await db.libraryMaterial.count({ where: { remote: { not: null } } }),
    };
    console.log("MIKADO_TRANSFER source", JSON.stringify(counts));
    return counts;
  } finally {
    await db.$disconnect();
  }
}

async function accountsAndFiles(db: PrismaClient, apply: boolean) {
  await checkProject(db);
  await ensurePrivateBucket(apply);
  const { verified } = await migrateIdentities(db, apply);
  let files = 0, bytes = 0;
  for (const field of storageFields) {
    const totals = await migrateField(db, field, apply ? "--apply" : "--verify");
    if (totals.pending || totals.verified !== totals.files) throw invalid();
    files += totals.verified;
    bytes += totals.bytes;
  }
  console.log("MIKADO_TRANSFER", apply ? "imported" : "verified", JSON.stringify({ accounts: verified, files, bytes }));
  return { accounts: verified, files, bytes };
}

let step = "autorisation";
async function run() {
  // Si les deux fournisseurs coexistent, un changement de variable seul ne
  // doit jamais publier une base vide ou un transfert interrompu.
  if (process.argv[2] === "--active") {
    if (process.env.VERCEL_ENV !== "production" || process.env.MIKADO_BACKEND !== "supabase") throw invalid();
    step = "production Supabase";
    const db = new PrismaClient({ datasourceUrl: supabaseDatabaseUrls(process.env).DATABASE_URL_UNPOOLED });
    try {
      await checkProject(db);
      await ensurePrivateBucket(false);
      if (await db.user.count({ where: { passwordHash: { not: null } } })) throw invalid();
      for (const field of storageFields) {
        // Les deux identifiants sont tirés de la liste constante de champs binaires.
        const table = Prisma.raw(`"${field.model}"`);
        const column = Prisma.raw(`"${field.bytes}"`);
        const [row] = await db.$queryRaw<{ pending: boolean }[]>`
          SELECT EXISTS (SELECT FROM public.${table} WHERE ${column} IS NOT NULL) AS pending`;
        if (row.pending) throw invalid();
      }
    } finally {
      await db.$disconnect();
    }
    return;
  }
  const stage = transferStage(process.env);
  if (process.argv[2] === "--validate") return;
  if (process.argv.length !== 2) throw invalid();
  const source = process.env.DATABASE_URL_UNPOOLED;
  if (!source) throw invalid();
  step = "projet Supabase";
  if (!await inspectTarget(stage !== "resume")) throw invalid();
  const urls = supabaseDatabaseUrls({ ...process.env, MIKADO_BACKEND: "supabase" });
  Object.assign(process.env, urls, { MIKADO_BACKEND: "supabase" });
  step = "source et historique";
  const result = transferDatabase(source, stage === "resume" ? "verify" : "dry-run");
  if (result) console.log("MIKADO_TRANSFER", result);
  const expected = await sourceCounts(source);

  if (stage === "freeze") {
    console.log("MIKADO_TRANSFER ready_for_maintenance");
    return;
  }

  step = "maintenance";
  await ensureFrozen();
  if (stage === "copy") {
    step = "copie PostgreSQL";
    console.log("MIKADO_TRANSFER", transferDatabase(source, "copy"));
  }
  step = "empreinte Neon";
  transferDatabase(source, "verify");
  step = "historique Prisma";
  const status = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "status"], { stdio: "ignore" });
  if (status.status !== 0) throw invalid();
  const db = new PrismaClient({ datasourceUrl: urls.DATABASE_URL_UNPOOLED });
  const pooled = new PrismaClient({ datasourceUrl: urls.DATABASE_URL });
  try {
    step = "comptes et fichiers";
    const imported = await accountsAndFiles(db, true);
    step = "relecture des comptes et fichiers";
    const checked = await accountsAndFiles(db, false);
    if (checked.accounts !== expected.accounts || imported.bytes !== checked.bytes ||
        imported.files !== checked.files || checked.accounts !== imported.accounts) throw invalid();
    step = "contrôle du pool de production";
    if (await pooled.quote.count() !== expected.quotes || await pooled.revision.count() !== expected.revisions ||
        await pooled.libraryMaterial.count({ where: { remote: { not: null } } }) !== expected.remoteLinks ||
        await pooled.user.count({ where: { supabaseId: { not: null } } }) !== expected.accounts) throw invalid();
  } finally {
    await Promise.all([db.$disconnect(), pooled.$disconnect()]);
  }
  step = "vérification finale de la source";
  await ensureFrozen();
  transferDatabase(source, "verify");
  console.log("MIKADO_TRANSFER verified_for_production");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(() => {
    console.error("MIKADO_TRANSFER interrompu", step);
    process.exitCode = 1;
  });
}
