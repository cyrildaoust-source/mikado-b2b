type Environment = Readonly<NodeJS.ProcessEnv>;

// Les clés et la base de préversion proviennent exclusivement du projet BETA.
function projectSettings(env: Environment) {
  const prefix = env.VERCEL_ENV === "preview" ? "BETA_" : "";

  return { prefix, read: (name: string) => env[prefix + name]?.trim() };
}

export function supabaseEnabled(env: Environment = process.env) {
  const preview = env.VERCEL_ENV === "preview";
  const mode = (preview ? env.PREVIEW_MIKADO_BACKEND : env.MIKADO_BACKEND)?.trim();

  if (env.VERCEL === "1" && !preview && env.VERCEL_ENV !== "production" && env.VERCEL_ENV !== "development")
    throw Error("Supabase est désactivé.");

  // Le mode PostgreSQL direct est réservé au développement et aux tests.
  if (!mode || mode === "postgres") {
    if (preview || env.VERCEL_ENV === "production") throw Error("Supabase est désactivé.");
    return false;
  }
  if (mode !== "supabase") throw Error("Valeur MIKADO_BACKEND inconnue.");
  if (preview && (env.APP_DEMO_MODE !== "true" || env.MAIL_SIMULATE !== "true"))
    throw Error("Supabase est désactivé.");

  return true;
}

export function supabaseConfig(env: Environment = process.env) {
  if (!supabaseEnabled(env)) throw Error("Supabase est désactivé.");
  const { read } = projectSettings(env);
  const url = read("SUPABASE_URL")?.replace(/\/$/, "");
  const secretKey = read("SUPABASE_SECRET_KEY");
  const publishableKey = read("SUPABASE_PUBLISHABLE_KEY");
  const bucket = read("SUPABASE_BUCKET") || "mikado-prive";

  if (!url || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url))
    throw Error("URL du projet Supabase absente ou invalide.");

  if (!secretKey || !publishableKey || secretKey === publishableKey ||
      secretKey.startsWith("sb_publishable_") || publishableKey.startsWith("sb_secret_"))
    throw Error("Clés Supabase manquantes ou incorrectes.");

  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(bucket))
    throw Error("Nom du bucket privé invalide.");
  const project = read("SUPABASE_PROJECT_REF");

  if (project && url !== `https://${project}.supabase.co`)
    throw Error("URL du projet Supabase absente ou invalide.");

  if (env.VERCEL_ENV === "preview" &&
      (url === env.SUPABASE_URL?.trim().replace(/\/$/, "") ||
        (env.SUPABASE_PROJECT_REF && url === `https://${env.SUPABASE_PROJECT_REF.trim()}.supabase.co`) ||
        secretKey === env.SUPABASE_SECRET_KEY?.trim() ||
        publishableKey === env.SUPABASE_PUBLISHABLE_KEY?.trim()))
    throw Error("Les projets Supabase de préversion et de production doivent être distincts.");

  return { url, secretKey, publishableKey, bucket };
}

const poolerHost = /^[a-z0-9-]+\.pooler\.supabase\.com$/;

function checkDatabase(raw: string | undefined, ref: string, direct: boolean) {
  const problem = "La connexion Postgres doit viser le projet Supabase configuré.";

  if (!raw || !URL.canParse(raw)) throw Error(problem);
  const db = new URL(raw);
  const host = db.hostname;

  const pool = poolerHost.test(host)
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

  return raw;
}

// Le pooler du Marketplace est prioritaire. Les URL manuelles sont validées
// contre la référence du projet Supabase et ne sont jamais utilisées en démo Vercel.
export function supabaseDatabaseUrls(env: Environment) {
  const ref = new URL(supabaseConfig(env).url).hostname.split(".")[0];
  const { prefix, read } = projectSettings(env);
  const host = read("POSTGRES_POOLER_HOST");
  const password = env[prefix + "POSTGRES_PASSWORD"];
  let runtime: string | undefined, direct: string | undefined;

  if (prefix === "BETA_" || host || (password && read("SUPABASE_PROJECT_REF"))) {
    const user = read("POSTGRES_USER");
    const dbHost = read("POSTGRES_HOST");
    const database = read("POSTGRES_DATABASE");

    if (!host || !poolerHost.test(host) || !password || read("SUPABASE_PROJECT_REF") !== ref ||
        (user && user !== "postgres" && user !== `postgres.${ref}`) ||
        (dbHost && dbHost !== `db.${ref}.supabase.co` && dbHost !== host) ||
        (database && database !== "postgres"))
      throw Error("La connexion Postgres doit viser le projet Supabase configuré.");

    const base = `postgresql://postgres.${ref}:${encodeURIComponent(password)}@${host}`;
    runtime = `${base}:6543/postgres?sslmode=require&pgbouncer=true`;
    direct = `${base}:5432/postgres?sslmode=require`;
  } else {
    runtime = read("DATABASE_URL");
    direct = read("DATABASE_URL_UNPOOLED");
  }

  if (!direct) throw Error("URL de migration absente.");

  return {
    DATABASE_URL: checkDatabase(runtime, ref, false),
    DATABASE_URL_UNPOOLED: checkDatabase(direct, ref, true),
  };
}

export function configureSupabaseDatabase() {
  if (!supabaseEnabled()) return false;

  Object.assign(process.env, supabaseDatabaseUrls(process.env));

  return true;
}

export function assertSupabaseTarget() {
  return supabaseDatabaseUrls(process.env).DATABASE_URL_UNPOOLED;
}
