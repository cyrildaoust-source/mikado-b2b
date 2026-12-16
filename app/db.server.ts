import { type Prisma, PrismaClient } from "@prisma/client";
import { configureSupabaseDatabase } from "./services/supabase-config.server";
import { errorFields } from "./domain/fields";

configureSupabaseDatabase();

// Laisser jusqu’à 20 secondes au premier accès, sauf délai explicite dans l’URL.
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
export function isUnreachable(cause: unknown) {
  const e = errorFields(cause);
  return (
    e.name === "PrismaClientInitializationError" ||
    e.code === "P1001" ||
    e.errorCode === "P1001" ||
    /Can't reach database server/i.test(e.message)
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

export async function lockQuote(tx: Prisma.TransactionClient, quoteId: number) {
  await tx.$queryRaw`SELECT id FROM "Quote" WHERE id = ${quoteId} FOR UPDATE`;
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
