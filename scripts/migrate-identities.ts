import { createHash, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { PrismaClient } from "@prisma/client";
import { createSupabaseIdentity } from "../app/services/supabase-auth.server";
import { assertSupabaseTarget, supabaseConfig } from "../app/services/supabase-config.server";
import { ensurePrivateBucket } from "../app/services/object-storage.server";

type Identity = { id: string; confirmed: boolean; marker: string | null };
type Lookup = (email: string) => Promise<Identity[]>;

export async function checkProject(db: PrismaClient) {
  const owner = (process.env.ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL)?.trim().toLowerCase();
  if (!owner || !(await db.user.findFirst({
    where: { role: "admin", active: true, email: owner, OR: [{ passwordHash: { not: null } }, { supabaseId: { not: null } }] },
    select: { id: true },
  }))) throw Error("Le compte administrateur de Mikado doit être accessible.");
  await checkPrivateProject(db);
}

export async function checkPrivateProject(db: PrismaClient) {
  const [rights] = await db.$queryRaw<{ safe: boolean }[]>`
    SELECT (SELECT count(*) = 2 FROM pg_roles WHERE rolname IN ('anon', 'authenticated'))
      AND NOT EXISTS (
        SELECT FROM pg_class c CROSS JOIN pg_roles r
        WHERE c.relnamespace = 'public'::regnamespace
          AND r.rolname IN ('anon', 'authenticated') AND c.relkind IN ('r', 'p', 'f', 'v', 'm')
          AND (has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
      )
      AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'storage.objects'::regclass)
      AND NOT EXISTS (SELECT FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects')
      AS safe`;
  if (!rights?.safe) throw Error("Permissions incompatibles avec un projet privé.");
  const { url, publishableKey } = supabaseConfig();
  const response = await fetch(url + "/auth/v1/settings", {
    headers: { apikey: publishableKey }, redirect: "error", signal: AbortSignal.timeout(8000),
  });
  const auth = response.ok && await response.json();
  if (auth?.disable_signup !== true || auth.external?.email !== true || auth.external?.anonymous_users === true)
    throw Error("Vérifiez les inscriptions et la connexion par e-mail.");
}

export async function migrateIdentities(db: PrismaClient, apply: boolean, lookup: Lookup = (email) =>
  db.$queryRaw<Identity[]>`SELECT id::text, email_confirmed_at IS NOT NULL AS confirmed,
      raw_app_meta_data ->> 'mikado_import' AS marker
    FROM auth.users WHERE lower(email) = ${email} AND deleted_at IS NULL`) {
  const accounts = await db.user.findMany({
    where: { OR: [{ passwordHash: { not: null } }, { supabaseId: { not: null } }] },
    select: { id: true, email: true, createdAt: true, supabaseId: true, sessionVersion: true },
    orderBy: { id: "asc" },
  });
  const canonical = (email: string) => email.trim().toLowerCase();
  if (accounts.length === 0 || new Set(accounts.map((u) => canonical(u.email))).size !== accounts.length)
    throw Error("Comptes absents ou adresses ambiguës.");
  let migrated = 0;
  for (const user of accounts) {
    const email = canonical(user.email);
    const marker = createHash("sha256").update(JSON.stringify([user.id, email, user.createdAt])).digest("hex");
    let matches = await lookup(email);
    if (!user.supabaseId && apply && !matches.length) {
      // Un compte créé avant une interruption ne peut être repris qu'avec le marqueur administrateur.
      const id = await createSupabaseIdentity(email, randomBytes(36).toString("base64url") + "aZ9!", marker);
      matches = await lookup(email);
      if (matches[0]?.id !== id) throw Error("Création non confirmée.");
    }
    const identity = matches[0];
    if (matches.length !== 1 || !identity?.confirmed ||
        (user.supabaseId ? identity.id !== user.supabaseId : identity.marker !== marker))
      throw Error("Identité absente, non confirmée ou différente.");
    if (user.supabaseId) continue;
    if (!apply) throw Error("Compte à migrer.");
    await db.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: {
          id: user.id, email: user.email, sessionVersion: user.sessionVersion,
          supabaseId: null, passwordHash: { not: null },
        },
        data: { supabaseId: identity.id, passwordHash: null, sessionVersion: { increment: 1 } },
      });
      if (updated.count !== 1) throw Error("Compte modifié pendant la migration.");
      const invalidate = { where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } };
      await tx.passwordReset.updateMany(invalidate);
      await tx.invite.updateMany(invalidate);
    });
    migrated++;
  }
  if (await db.user.count({ where: { passwordHash: { not: null } } }))
    throw Error("Il reste des mots de passe locaux.");
  return { verified: accounts.length, migrated };
}

async function main(args: string[]) {
  if (process.env.VERCEL_ENV === "preview" || args.length > 1 || (args.length && !["--verify", "--apply"].includes(args[0])))
    throw Error("Commande invalide.");
  const apply = args[0] === "--apply";
  const db = new PrismaClient({ datasourceUrl: assertSupabaseTarget() });
  let step = "administrateur, permissions et inscription";
  try {
    await checkProject(db);
    step = "bucket privé";
    await ensurePrivateBucket(apply);
    step = "comptes de test";
    console.log("Comptes Mikado", await migrateIdentities(db, apply));
  } catch {
    console.error(`Échec du contrôle (${step}). Vérifiez docs/supabase.md.`);
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(() => {
    console.error("Contrôle interrompu. Vérifiez la cible Supabase, les droits, Auth, le bucket et les correspondances de comptes (docs/supabase.md).");
    process.exitCode = 1;
  });
}
