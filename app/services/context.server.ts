import type { Admin } from "./shopify-api.server";
import type { SessionUser } from "./auth.server";
import { supabaseDatabaseUrls } from "./supabase-config.server";

export function isDemo() {
  if (process.env.APP_DEMO_MODE !== "true") return false;
  if (process.env.VERCEL_ENV === "preview") {
    supabaseDatabaseUrls(process.env);
  } else if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production") {
    throw new Error("Le mode de démonstration est interdit en production.");
  }
  return true;
}

export type Context = {
  shop: string;
  admin: Admin | null;
  demo: boolean;
  actor: string | null;
  /** Compte de l'outil pro ; null en démonstration anonyme. */
  user: SessionUser | null;
};

/** Le stock reste en préparation chez Mikado tant que le catalogue est fermé. */
export function architectSamplesEnabled() {
  return process.env.ARCHITECT_SAMPLES === "true";
}

export function canAccessSamples(c: Context) {
  return c.user?.role === "admin" || (!!c.user && architectSamplesEnabled());
}

export function canTryClient(c: Context) {
  const u = c.user;
  return u?.role === "architect" && (!!u.team?.includes(u.id) || u.email.toLowerCase() === "shop@mikadodeco.be");
}

const demoUser: SessionUser = {
  id: 0,
  email: "demo@local",
  name: "Démonstration",
  role: "admin",
};

async function demoAs(): Promise<SessionUser | null> {
  const email = process.env.APP_DEMO_AS;
  if (!email) return null;
  const { default: db } = await import("../db.server");
  const u = await db.user.findUnique({ where: { email } });
  if (!u) return null;
  const { houseTeam } = await import("./auth.server");
  const team = await houseTeam(u);
  const user: SessionUser = {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role === "admin" ? "admin" : "architect",
  };
  if (team) user.team = team;
  return user;
}

async function demoAccount(request: Request) {
  const email = process.env.APP_DEMO_LOGIN;
  if (!email) return (await demoAs()) ?? demoUser;
  const { requireUser, normalizeEmail } = await import("./auth.server");
  const user = await requireUser(request);
  if (user.role !== "architect" || user.email !== normalizeEmail(email))
    throw new Response("Accès réservé à l’architecte de démonstration.", { status: 403 });
  return user;
}

export async function context(request: Request): Promise<Context> {
  if (isDemo()) {
    const u = new URL(request.url);
    if (process.env.VERCEL_ENV !== "preview" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))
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
      user: await demoAccount(request),
    };
  }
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
    user,
  };
}

export type OwnerScope = number | number[] | null;

export function ownerScope(c: Context): OwnerScope {
  if (!c.user || c.user.role === "admin") return null;
  return c.user.team ?? c.user.id;
}

export function ownerWhere(owner: OwnerScope) {
  if (owner === null) return {};
  return { ownerId: Array.isArray(owner) ? { in: owner } : owner };
}

export function isExternal(c: Context) {
  return Boolean(c.user && c.user.role !== "admin");
}

export function canCreateQuotes(c: Context) {
  if (c.demo && !process.env.APP_DEMO_AS && !process.env.APP_DEMO_LOGIN) return true;
  return c.user?.role !== "admin";
}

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
  if (c.user?.role !== "admin")
    throw new Response("Réservé à Mikado Deco", { status: 403 });
}
