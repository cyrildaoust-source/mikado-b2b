import { spawnSync } from "node:child_process";
import { supabaseDatabaseUrls, supabaseEnabled } from "../app/services/supabase-config.server";

const urls = supabaseEnabled() ? supabaseDatabaseUrls(process.env) : null;

if (urls && process.env.VERCEL_ENV === "preview") {
  const { DATABASE_URL, DATABASE_URL_UNPOOLED, POSTGRES_URL, POSTGRES_URL_NON_POOLING, POSTGRES_PRISMA_URL } = process.env;
  const production = [DATABASE_URL, DATABASE_URL_UNPOOLED, POSTGRES_URL, POSTGRES_URL_NON_POOLING, POSTGRES_PRISMA_URL];

  if (production.includes(urls.DATABASE_URL) || production.includes(urls.DATABASE_URL_UNPOOLED))
    throw Error("Préversion refusée, la base PREVIEW est aussi la base reliée sans préfixe.");
}

if (process.argv[2] === "--") {
  const command = process.argv.slice(3);

  if (!urls || !["prisma generate", "react-router build", "prisma migrate deploy"].includes(command.join(" ")))
    throw Error("Commande de construction Supabase refusée.");

  // Prisma peut inclure des informations de connexion dans ses diagnostics.
  const result = spawnSync("npx", command, {
    env: { ...process.env, ...urls },
    stdio: command[0] === "prisma" ? "ignore" : "inherit",
  });

  if (result.status !== 0) {
    console.error(`Échec de la commande ${command.join(" ")}.`);
    process.exitCode = result.status ?? 1;
  }
}
