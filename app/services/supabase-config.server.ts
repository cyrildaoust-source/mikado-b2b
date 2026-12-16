function setting(name: string) {
  const key = process.env.VERCEL_ENV === "preview" ? `PREVIEW_${name}` : name;
  return process.env[key]?.trim();
}

export function supabaseEnabled() {
  const mode = setting("MIKADO_BACKEND");
  if (mode === "supabase") return true;
  if (!mode || mode === "postgres") return false;
  throw Error("Valeur MIKADO_BACKEND inconnue.");
}

export function supabaseConfig() {
  if (!supabaseEnabled()) throw Error("Supabase est désactivé.");
  const url = setting("SUPABASE_URL")?.replace(/\/$/, "");
  const secretKey = setting("SUPABASE_SECRET_KEY");
  const publishableKey = setting("SUPABASE_PUBLISHABLE_KEY");
  const bucket = setting("SUPABASE_BUCKET") || "mikado-prive";
  if (!url || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url))
    throw Error("URL du projet Supabase absente ou invalide.");
  if (!secretKey || !publishableKey || secretKey === publishableKey ||
      secretKey.startsWith("sb_publishable_") || publishableKey.startsWith("sb_secret_"))
    throw Error("Clés Supabase manquantes ou incorrectes.");
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(bucket))
    throw Error("Nom du bucket privé invalide.");
  if (process.env.VERCEL_ENV === "preview" &&
      (url === process.env.SUPABASE_URL?.trim().replace(/\/$/, "") ||
        secretKey === process.env.SUPABASE_SECRET_KEY?.trim()))
    throw Error("Les projets Supabase de préversion et de production doivent être distincts.");
  return { url, secretKey, publishableKey, bucket };
}

function checkDatabase(raw: string | undefined, ref: string, direct: boolean) {
  const problem = "La connexion Postgres doit viser le projet Supabase configuré.";
  if (!raw || !URL.canParse(raw)) throw Error(problem);
  const db = new URL(raw);
  const host = db.hostname;
  const pool = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)
    && decodeURIComponent(db.username).endsWith(`.${ref}`);
  const native = host === `db.${ref}.supabase.co`;
  if (!["postgresql:", "postgres:"].includes(db.protocol) || (!pool && !native) ||
      db.pathname !== "/postgres" || !db.username || !db.password || db.hash)
    throw Error(problem);
  if (db.port && db.port !== "5432" && (direct || !pool || db.port !== "6543"))
    throw Error("Utilisez la connexion directe ou le pooler de session pour les migrations.");
  const allowed = new Set(["schema", "sslmode", "pgbouncer", "connection_limit", "connect_timeout", "pool_timeout", "statement_cache_size"]);
  for (const key of db.searchParams.keys()) {
    if (!allowed.has(key) || db.searchParams.getAll(key).length !== 1) throw Error(problem);
  }
  if ((db.searchParams.get("schema") ?? "public") !== "public" ||
      !["require", "verify-full"].includes(db.searchParams.get("sslmode") ?? ""))
    throw Error("Les connexions Supabase exigent TLS et le schéma public.");
  if (direct && db.searchParams.get("pgbouncer") === "true")
    throw Error("La connexion de migration ne peut pas utiliser le mode transaction.");
  if (db.port === "6543" && db.searchParams.get("pgbouncer") !== "true")
    throw Error("Le pooler en mode transaction requiert pgbouncer=true avec Prisma 6.");
}

export function assertSupabaseTarget() {
  const ref = new URL(supabaseConfig().url).hostname.split(".")[0];
  checkDatabase(setting("DATABASE_URL"), ref, false);
  const direct = setting("DATABASE_URL_UNPOOLED");
  checkDatabase(direct, ref, true);
  if (!direct) throw Error("URL de migration absente.");
  return direct;
}
