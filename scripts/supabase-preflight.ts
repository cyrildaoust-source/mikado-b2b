import { PrismaClient } from "@prisma/client";
import { pathToFileURL } from "node:url";
import { supabaseConfig, supabaseDatabaseUrls } from "../app/services/supabase-config.server";

type Probe = { ok: boolean; data?: unknown };
type Settings = { disable_signup?: boolean; external?: { email?: boolean; anonymous_users?: boolean } };

async function probe(url: string, key: string, settings = false): Promise<Probe> {
  const headers = new Headers({ apikey: key });
  if (key.startsWith("eyJ")) headers.set("Authorization", "Bearer " + key);
  try {
    const response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(15000) });
    if (response.ok && settings) return { ok: true, data: await response.json() };
    await response.body?.cancel();
    return { ok: response.ok };
  } catch {
    return { ok: false };
  }
}

export function authChecks(settings: Settings | undefined) {
  return {
    registrationClosed: settings?.disable_signup === true,
    email: settings?.external?.email === true,
    anonymousOff: settings?.external?.anonymous_users === false,
  };
}

// Aucune sortie brute venant de Prisma ou de l’API, même si le fournisseur renvoie une erreur.
export async function inspectTarget(initial: boolean) {
  if (process.env.VERCEL_ENV !== "production") throw Error("Contrôle réservé à la production.");
  return inspect({ ...process.env, MIKADO_BACKEND: "supabase" }, initial, false);
}

export async function inspectPreview(initial: boolean) {
  const env = process.env;
  if (env.VERCEL_ENV !== "preview" || env.APP_DEMO_MODE !== "true" || env.MAIL_SIMULATE !== "true" ||
      env.PREVIEW_MIKADO_BACKEND !== "supabase" || !env.BETA_SUPABASE_PROJECT_REF)
    throw Error("Configuration de préversion incomplète.");
  return inspect(env, initial, true);
}

async function inspect(env: NodeJS.ProcessEnv, initial: boolean, preview: boolean) {
  const { url, publishableKey, secretKey } = supabaseConfig(env);
  const [settings, admin, storage] = await Promise.all([
    probe(url + "/auth/v1/settings", publishableKey, true),
    probe(url + "/auth/v1/admin/users?page=1&per_page=1", secretKey),
    probe(url + "/storage/v1/bucket", secretKey),
  ]);
  const auth = { settings: settings.ok, ...authChecks(settings.data as Settings), admin: admin.ok, storage: storage.ok };
  console.log("MIKADO_CHECK auth", JSON.stringify(auth));
  const { DATABASE_URL, DATABASE_URL_UNPOOLED } = supabaseDatabaseUrls(env);
  const direct = new PrismaClient({ datasourceUrl: DATABASE_URL_UNPOOLED });
  const pooled = new PrismaClient({ datasourceUrl: DATABASE_URL });
  try {
    const [target] = await direct.$queryRaw<{
      tables: number; users: number; buckets: number; objects: number; private_storage: boolean; writable: boolean;
    }[]>`
      SELECT
        (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p','f')) AS tables,
        (SELECT count(*)::int FROM auth.users) AS users,
        (SELECT count(*)::int FROM storage.buckets) AS buckets,
        (SELECT count(*)::int FROM storage.objects) AS objects,
        (SELECT relrowsecurity FROM pg_class WHERE oid = 'storage.objects'::regclass)
          AND NOT EXISTS (SELECT FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects') AS private_storage,
        has_schema_privilege('public','CREATE') AND has_schema_privilege('public','USAGE') AS writable`;
    console.log("MIKADO_CHECK target", JSON.stringify(target));
    await pooled.$queryRaw`SELECT 1`;
    const ready = {
      pool: true,
      frankfurt: new URL(DATABASE_URL_UNPOOLED).hostname.includes("-eu-central-1."),
      mail: preview ? env.MAIL_SIMULATE === "true" : Boolean(env.RESEND_API_KEY) && env.MAIL_SIMULATE !== "true",
      private: target.private_storage && target.writable,
      dedicated: (!preview || !target.users) && (!initial || !(target.tables || target.users || target.buckets || target.objects)),
    };
    console.log("MIKADO_CHECK database", JSON.stringify(ready));
    return Object.values({ ...auth, ...ready }).every(Boolean);
  } finally {
    await Promise.all([pooled.$disconnect(), direct.$disconnect()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  inspectTarget(true).then((ok) => {
    console.log("MIKADO_CHECK initial", ok ? "READY" : "BLOCKED");
    if (!ok) process.exitCode = 1;
  }).catch(() => {
    console.error("MIKADO_CHECK initial ERROR");
    process.exitCode = 1;
  });
}
