import { PrismaClient } from "@prisma/client";

// Neon fournit DATABASE_URL ; une autre base Vercel peut ne fournir que POSTGRES_URL.
process.env.DATABASE_URL ||= process.env.POSTGRES_URL;
// Préversion : la base de test (préfixe PREVIEW), jamais celle de production.
if (process.env.VERCEL_ENV === "preview") {
  if (!process.env.PREVIEW_DATABASE_URL)
    throw Error("Préversion sans base de test : reliez la base PREVIEW.");
  process.env.DATABASE_URL = process.env.PREVIEW_DATABASE_URL;
  process.env.DATABASE_URL_UNPOOLED = process.env.PREVIEW_DATABASE_URL_UNPOOLED || process.env.PREVIEW_DATABASE_URL;
}

/**
 * Base en veille (11/12/2026) : Neon endort la base après quelques minutes sans
 * visite. La première requête qui la réveille dépassait les 5 secondes que
 * Prisma laisse par défaut, et la connexion de Cyril tombait sur la page
 * d'erreur (« Can't reach database server »), puis passait au second essai.
 * On laisse 20 secondes au réveil, sauf si l'adresse fixe déjà un délai.
 */
export function withWakeTimeout(url: string | undefined, seconds = 20) {
  if (!url || /[?&]connect_timeout=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}connect_timeout=${seconds}`;
}
process.env.DATABASE_URL = withWakeTimeout(process.env.DATABASE_URL);

/**
 * Un échec de connexion (la requête n'est jamais partie) se retente une fois.
 * Une autre erreur, ou une requête partie puis coupée, remonte telle quelle :
 * une écriture ne se rejoue jamais.
 */
export function isUnreachable(e: unknown) {
  if (!e || typeof e !== "object") return false;
  // SAFETY: erreur Prisma ou réseau : seuls ces champs, optionnels, sont lus.
  const err = e as { name?: string; code?: string; errorCode?: string; message?: string };
  return (
    err.name === "PrismaClientInitializationError" ||
    err.code === "P1001" ||
    err.errorCode === "P1001" ||
    /Can't reach database server/i.test(err.message ?? "")
  );
}

export async function retryOnceIfUnreachable<T>(run: () => Promise<T>, waitMs = 1000): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!isUnreachable(e)) throw e;
    await new Promise((r) => setTimeout(r, waitMs));
    return run();
  }
}

function createClient() {
  // SAFETY: le client étendu garde les méthodes de PrismaClient ; l'extension ne fait que relancer une requête.
  return new PrismaClient().$extends({
    query: {
      $allOperations: ({ args, query }) => retryOnceIfUnreachable(() => query(args)),
    },
  }) as unknown as PrismaClient;
}

declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient;
}

if (process.env.NODE_ENV !== "production") {
  if (!global.prismaGlobal) {
    global.prismaGlobal = createClient();
  }
}

const prisma = global.prismaGlobal ?? createClient();

export default prisma;
