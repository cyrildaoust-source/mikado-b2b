import type { Admin } from "./shopify-api.server";
import type { SessionUser } from "./auth.server";
import { isStandalone } from "./mode.server";

export function isDemo() {
  if (
    process.env.APP_DEMO_MODE === "true" &&
    process.env.NODE_ENV === "production" &&
    !(process.env.VERCEL_ENV === "preview" && process.env.PREVIEW_DATABASE_URL)
  )
    throw new Error("Le mode de démonstration est interdit en production.");
  return process.env.APP_DEMO_MODE === "true";
}

export type Context = {
  shop: string;
  admin: Admin | null;
  demo: boolean;
  actor: string | null;
  /** Ouvert dans l'admin Shopify (App Bridge disponible). */
  embedded: boolean;
  /** Compte de l'outil pro ; null dans l'admin Shopify. */
  user: SessionUser | null;
};

const demoUser: SessionUser = {
  id: 0,
  email: "demo@local",
  name: "Démonstration",
  role: "admin",
};

/**
 * Démo vue par un compte de la base (APP_DEMO_AS = adresse) : sert aux
 * captures d'écran côté architecte, en local ou en préversion.
 */
async function demoAs(): Promise<SessionUser | null> {
  const email = process.env.APP_DEMO_AS;
  if (!email) return null;
  const { default: db } = await import("../db.server");
  const u = await db.user.findUnique({ where: { email } });
  if (!u) return null;
  const { houseTeam } = await import("./auth.server");
  const team = await houseTeam(u);
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role === "admin" ? "admin" : "architect",
    ...(team ? { team } : {}),
  };
}

export async function context(request: Request): Promise<Context> {
  if (isDemo()) {
    const u = new URL(request.url);
    // Démo : en local, ou dans une préversion Vercel, protégée par la
    // connexion Vercel et reliée à la base de test (db.server, vercel-build).
    const preview = process.env.VERCEL_ENV === "preview" && Boolean(process.env.PREVIEW_DATABASE_URL);
    if (!preview && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))
      throw new Response("Mode local uniquement", { status: 403 });
    const origin = request.headers.get("origin");
    if (
      request.method !== "GET" &&
      (!origin || new URL(origin).host !== u.host)
    )
      throw new Response("Origine refusée", { status: 403 });
    return {
      shop: "demo.local",
      admin: null,
      demo: true,
      actor: "demo",
      embedded: false,
      user: (await demoAs()) ?? demoUser,
    };
  }
  if (isStandalone()) {
    const { requireUser } = await import("./auth.server");
    const { standaloneAdmin, standaloneShop } = await import(
      "./admin-client.server"
    );
    const user = await requireUser(request);
    return {
      shop: standaloneShop(),
      admin: standaloneAdmin(),
      demo: false,
      actor: `user:${user.id}`,
      embedded: false,
      user,
    };
  }
  const { authenticate } = await import("../shopify.server");
  const result = await authenticate.admin(request);
  const { session, admin } = result;
  const actor =
    ("sessionToken" in result ? String(result.sessionToken.sub) : null) || null;
  return { shop: session.shop, admin, demo: false, actor, embedded: true, user: null };
}

/** Propriétaires dont on voit les devis : null pour Mikado Deco (tous). */
export type OwnerScope = number | number[] | null;

/**
 * Propriétaire à filtrer : une architecte ne voit que ses devis ; un compte
 * boutique voit ceux de tous les comptes boutique (Cyril, 06/12/2026).
 */
export function ownerScope(c: Context): OwnerScope {
  if (!c.user || c.user.role === "admin") return null;
  return c.user.team ?? c.user.id;
}

/** Filtre Prisma sur le propriétaire d'un devis. */
export function ownerWhere(owner: OwnerScope) {
  if (owner === null) return {};
  return { ownerId: Array.isArray(owner) ? { in: owner } : owner };
}

/**
 * Compte hors Mikado Deco (architecte externe). Tout rôle autre que « admin »
 * compte comme externe : refus par défaut des données de la boutique.
 */
export function isExternal(c: Context) {
  return Boolean(c.user && c.user.role !== "admin");
}

/**
 * Le compte Mikado Deco sert de tableau de bord : il suit les devis des
 * architectes, il n'en crée pas (Cyril, 02/12/2026). La démo garde la
 * création pour qu'on puisse essayer l'outil.
 */
export function canCreateQuotes(c: Context) {
  // La démo anonyme montre tout ; une démo vue par un compte (APP_DEMO_AS)
  // montre ce que ce compte voit en ligne, admin compris.
  if (c.demo && !process.env.APP_DEMO_AS) return true;
  return c.user?.role !== "admin";
}

/**
 * Catalogue en consultation : le compte Mikado Deco parcourt le catalogue et
 * ses fiches (Cyril, 13/12/2026), sans devis ouvert ni ajout, puisqu'il n'en
 * crée pas. Les comptes qui créent des devis gardent tout.
 */
export function catalogReadOnly(c: Context) {
  return !canCreateQuotes(c);
}

/**
 * Bureau Mikado Deco : un compte admin connecté, hors démo anonyme. Il gère
 * les échantillons, le magasin et les visites du showroom des architectes.
 */
export function isMikadoDesk(c: Context) {
  return c.user?.role === "admin" && !canCreateQuotes(c);
}

export function requireCanCreateQuotes(c: Context) {
  if (!canCreateQuotes(c))
    throw new Response(
      "Le compte Mikado Deco ne crée pas de devis : connectez-vous avec un compte architecte.",
      { status: 403 },
    );
}

export function requireAdmin(c: Context) {
  if (c.user && c.user.role !== "admin")
    throw new Response("Réservé à Mikado Deco", { status: 403 });
}
