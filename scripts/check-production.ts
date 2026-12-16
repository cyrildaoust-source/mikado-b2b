import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";
import { ensurePrivateBucket } from "../app/services/object-storage.server";
import { supabaseDatabaseUrls } from "../app/services/supabase-config.server";
import { checkProject } from "./migrate-identities";
import { storageFields } from "./migrate-storage";

const invalid = () => Error("Vérification Supabase refusée.");

export function accessCheck(env: Readonly<NodeJS.ProcessEnv>) {
  const sha = env.MIKADO_ACCESS_CHECK;
  return !!sha && /^[0-9a-f]{40}$/.test(sha) && sha === env.VERCEL_GIT_COMMIT_SHA &&
    env.VERCEL_GIT_COMMIT_REF === "main" && env.VERCEL_ENV === "production" && env.VERCEL === "1";
}

// Diagnostic ponctuel de récupération sur un seul commit, en lecture seule.
// Aucun e-mail, identifiant, lien, jeton ou horodatage individuel ne sort de la base.
async function checkRecovery(db: PrismaClient) {
  const admin = (process.env.ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL)?.trim().toLowerCase();
  if (!admin) throw invalid();
  const rows = await db.$queryRaw<{
    account: string; linked: boolean; requested: boolean; usable: boolean; signed_in: boolean;
  }[]>`
    SELECT CASE WHEN u.role = 'admin' THEN 'admin' ELSE 'shop' END AS account,
      u.active AND a.id IS NOT NULL AND a.email_confirmed_at IS NOT NULL AND
        (a.banned_until IS NULL OR a.banned_until <= now()) AS linked,
      r."createdAt" IS NOT NULL AS requested,
      COALESCE(r."usedAt" IS NULL AND r."expiresAt" > (now() AT TIME ZONE 'UTC'), false) AS usable,
      COALESCE(u."lastLoginAt" > (a.created_at AT TIME ZONE 'UTC'), false) AS signed_in
    FROM public."User" u
    LEFT JOIN auth.users a ON u."supabaseId" = a.id AND lower(a.email) = lower(u.email) AND a.deleted_at IS NULL
    LEFT JOIN LATERAL (
      SELECT "createdAt","usedAt","expiresAt" FROM public."PasswordReset"
      WHERE "userId" = u.id AND "createdAt" > (a.created_at AT TIME ZONE 'UTC')
      ORDER BY "createdAt" DESC LIMIT 1
    ) r ON true
    WHERE (u.role = 'admin' AND u.email = ${admin}) OR
          (u.role = 'architect' AND u.house AND split_part(lower(u.email), '@', 1) = 'shop')
    ORDER BY u.id`;
  console.log("MIKADO_ACCESS", JSON.stringify(rows));
}

async function run() {
  const env = process.env;
  if (env.VERCEL_ENV !== "production" || env.MIKADO_BACKEND !== "supabase" ||
      env.APP_DEMO_MODE === "true" || env.MAIL_SIMULATE === "true") throw invalid();
  const db = new PrismaClient({ datasourceUrl: supabaseDatabaseUrls(env).DATABASE_URL_UNPOOLED });
  try {
    await checkProject(db);
    await ensurePrivateBucket(false);
    if (await db.user.count({ where: { passwordHash: { not: null } } })) throw invalid();
    for (const field of storageFields) {
      // Les identifiants sont tirés de la liste constante de champs binaires.
      const table = Prisma.raw(`"${field.model}"`);
      const column = Prisma.raw(`"${field.bytes}"`);
      const [row] = await db.$queryRaw<{ pending: boolean }[]>`
        SELECT EXISTS (SELECT FROM public.${table} WHERE ${column} IS NOT NULL) AS pending`;
      if (row.pending) throw invalid();
    }
    if (accessCheck(env)) await checkRecovery(db);
    console.log("MIKADO_CHECK production Supabase");
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch(() => {
    console.error("Échec du contrôle de la production Supabase.");
    process.exitCode = 1;
  });
}
