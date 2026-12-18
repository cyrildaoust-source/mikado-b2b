import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";
import { readState } from "../app/domain/quote";
import { ensurePrivateBucket } from "../app/services/object-storage.server";
import { pseudonym } from "../app/services/pseudonym.server";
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
// lastLoginAt est aussi renseigné par un lien de récupération. Seul Supabase
// permet de distinguer cette session d'une authentification ultérieure.
export async function checkRecovery(db: PrismaClient, numbers: string[]) {
  const admin = (process.env.ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL)?.trim().toLowerCase();
  const shop = process.env.SHOPIFY_SHOP;
  if (!admin || !process.env.SESSION_SECRET || (numbers.length && !shop)) throw invalid();
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const rows = await tx.$queryRaw<{
      id: number; email: string; account: string; linked: boolean; requested: boolean;
      usable: boolean; session_opened: boolean; signed_in: boolean;
    }[]>`
      SELECT u.id, u.email, CASE WHEN u.role = 'admin' THEN 'admin' ELSE 'shop' END AS account,
        u.active AND u.email = lower(trim(u.email)) AND a.id IS NOT NULL AND a.email_confirmed_at IS NOT NULL AND
          (a.banned_until IS NULL OR a.banned_until <= now()) AS linked,
        r."createdAt" IS NOT NULL AS requested,
        COALESCE(r."usedAt" IS NULL AND r."expiresAt" > (now() AT TIME ZONE 'UTC'), false) AS usable,
        COALESCE(u."lastLoginAt" > (a.created_at AT TIME ZONE 'UTC'), false) AS session_opened,
        COALESCE(a.last_sign_in_at > GREATEST(a.created_at, (
          SELECT max("usedAt") AT TIME ZONE 'UTC' FROM public."PasswordReset" WHERE "userId" = u.id
        )), false) AS signed_in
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
    const accounts = [];
    for (const row of rows) {
      const lock = await tx.authThrottle.findUnique({
        where: { key: pseudonym("email", row.email) }, select: { lockedUntil: true },
      });
      // Liste explicite : aucune adresse, date, référence ou clé dans les journaux.
      accounts.push({
        account: row.account, linked: row.linked, requested: row.requested, usable: row.usable,
        session_opened: row.session_opened, signed_in: row.signed_in,
        locked: !!lock?.lockedUntil && lock.lockedUntil > new Date(),
      });
    }
    const owners = rows.filter((row) => row.account === "shop");
    const records = numbers.length ? await tx.quote.findMany({
      where: { shop, number: { in: numbers } },
      select: { number: true, ownerId: true, status: true, state: true, _count: { select: { revisions: true } } },
    }) : [];
    const quotes = numbers.map((number) => {
      const q = records.find((r) => r.number === number);
      return {
        owned: owners.length === 1 && q?.ownerId === owners[0].id,
        listed: !!q && !["archived", "deleted"].includes(q.status),
        readable: !!q && !!readState(q.state), revisions: q?._count.revisions ?? 0,
      };
    });
    return { accounts, quotes };
  }, { isolationLevel: "RepeatableRead", timeout: 15_000 });
}

export async function checkStoredFiles(db: Prisma.TransactionClient) {
  // Vercel effectue ce contrôle avant « prisma migrate deploy ». Seule la toute
  // première installation du journal peut se présenter sans sa table de planches.
  const [journal] = await db.$queryRaw<{ installed: boolean; attempted: boolean }[]>`
    SELECT to_regclass('public."MoodJournalPage"') IS NOT NULL AS installed,
      EXISTS (SELECT FROM public._prisma_migrations
        WHERE migration_name = '20261218200000_project_journal' AND rolled_back_at IS NULL) AS attempted`;
  if (!journal || (!journal.installed && journal.attempted)) throw invalid();
  for (const field of storageFields) {
    if (field.model === "MoodJournalPage" && !journal.installed) continue;
    // Les identifiants sont tirés de la liste constante de champs binaires.
    const table = Prisma.raw(`"${field.model}"`);
    const column = Prisma.raw(`"${field.bytes}"`);
    const [row] = await db.$queryRaw<{ pending: boolean }[]>`
      SELECT EXISTS (SELECT FROM public.${table} WHERE ${column} IS NOT NULL) AS pending`;
    if (row.pending) throw invalid();
  }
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
    await checkStoredFiles(db);
    if (accessCheck(env)) {
      const result = await checkRecovery(db, process.argv.slice(2));
      console.log("MIKADO_ACCESS", JSON.stringify(result));
    }
    // Aucun nom ni fichier privé dans les journaux de déploiement.
    const hidden = await db.brandSetting.count({ where: { vendor: { not: "Mikado Deco" }, visible: false } });
    console.log("MIKADO_CHECK brand directory", JSON.stringify({ hidden }));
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
