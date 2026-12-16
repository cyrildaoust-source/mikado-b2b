import { createCookieSessionStorage, redirect } from "react-router";
import { renderMail } from "./mail-layout.server";
import { isLang, translator, type Lang } from "../i18n/core";
import { langCookie, requestLang } from "../i18n/lang.server";
import { audit } from "./audit-log.server";
import { pseudonym } from "./pseudonym.server";
import { isKeyOf } from "../domain/one-of";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Prisma, type User } from "@prisma/client";
import db from "../db.server";
import { recordAccount } from "./activity.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import { KeyedError } from "../lib/keyed-error";
import { supabaseEnabled } from "./supabase-config.server";
import { createSupabaseIdentity, updateSupabasePassword, verifySupabasePassword } from "./supabase-auth.server";

/**
 * Coût scrypt : « scrypt » = réglage par défaut de Node (N = 2^14), gardé pour
 * lire les anciennes empreintes ; « scrypt17 » = N = 2^17, r = 8, p = 1, le
 * minimum OWASP (audit du 12/12/2026). Une ancienne empreinte est refaite à
 * la connexion suivante.
 */
const COST = { scrypt: 1 << 14, scrypt17: 1 << 17 } as const;
type Kind = keyof typeof COST;

function scryptAsync(password: string, salt: Buffer, keylen: number, kind: Kind) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      keylen,
      { N: COST[kind], r: 8, p: 1, maxmem: 256 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}

export type Role = "admin" | "architect";
export type SessionUser = {
  id: number;
  email: string;
  name: string;
  role: Role;
  team?: number[];
  fromAdmin?: true;
};

export async function houseTeam(user: { id: number; role: string; house: boolean }) {
  if (user.role !== "architect" || !user.house) return undefined;
  const rows = await db.user.findMany({
    where: { role: "architect", house: true },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  return rows.map((r) => r.id);
}

function secret() {
  const s = process.env.SESSION_SECRET || "";
  if (s.length < 32)
    throw Error("SESSION_SECRET doit contenir au moins 32 caractères.");
  return s;
}

type SessionData = { userId: number; v: number; auth: string; admin: number; av: number; adminAuth: string };

export function authReady(user: Pick<User, "passwordHash" | "supabaseId">) {
  return supabaseEnabled() ? !!user.supabaseId : !!user.passwordHash;
}

function sessionBinding(user: Pick<User, "supabaseId" | "email">) {
  if (!supabaseEnabled()) return "local";
  return createHash("sha256").update(`${user.supabaseId}:${user.email}`).digest("base64url");
}

let storage: ReturnType<typeof createCookieSessionStorage<SessionData>> | null =
  null;
function sessions() {
  storage ??= createCookieSessionStorage<SessionData>({
    cookie: {
      name: "__mikado_pro",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
      secrets: [secret()],
    },
  });
  return storage;
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16),
    key = await scryptAsync(password, salt, 64, "scrypt17");
  return `scrypt17$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string | null) {
  if (!stored) return false;
  const [kind, salt, key] = stored.split("$");
  if (!isKeyOf(COST, kind) || !salt || !key) return false;
  const expected = Buffer.from(key, "base64"),
    actual = await scryptAsync(
      password,
      Buffer.from(salt, "base64"),
      expected.length,
      kind,
    );
  return timingSafeEqual(expected, actual);
}

export const weakHash = (stored: string | null) => !!stored?.startsWith("scrypt$");

export function passwordProblem(password: string) {
  if (password.length < 10)
    return "Le mot de passe doit contenir au moins 10 caractères.";
  if (password.length > 200 || (supabaseEnabled() && Buffer.byteLength(password) > 72))
    return "Mot de passe trop long.";
  return null;
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

export function ownerEmail(): string | null {
  const raw = process.env.ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL || "";
  return raw.trim() ? normalizeEmail(raw) : null;
}

export function adminAllowed(email: string) {
  const owner = ownerEmail();
  if (!owner) return process.env.NODE_ENV !== "production";
  return normalizeEmail(email) === owner;
}

export const refusedAdmin = (u: { role: string; email: string }) =>
  u.role === "admin" && !adminAllowed(u.email);

export async function retireOtherAdmins() {
  const owner = ownerEmail();
  if (!owner) return 0;
  const done = await db.user.updateMany({
    where: { role: "admin", email: { not: owner }, active: true },
    data: { active: false, sessionVersion: { increment: 1 } },
  });
  return done.count;
}

export async function currentUser(
  request: Request,
): Promise<SessionUser | null> {
  const session = await sessions().getSession(request.headers.get("Cookie"));
  const id = session.get("userId");
  if (id === undefined) return null;
  const user = await db.user.findUnique({ where: { id } });
  if (!user || !user.active || !authReady(user) || refusedAdmin(user))
    return null;
  if ((session.get("auth") ?? "local") !== sessionBinding(user)) return null;
  if ((session.get("v") ?? 0) !== user.sessionVersion) return null;
  const adminId = session.get("admin");
  if (adminId !== undefined && !(await adminBehind(adminId, session.get("av"), session.get("adminAuth"), user)))
    return null;
  const team = await houseTeam(user);
  const found: SessionUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role === "admin" ? "admin" : "architect",
  };
  if (team) found.team = team;
  if (adminId !== undefined) found.fromAdmin = true;
  return found;
}

export function architectEmailOf(adminEmail: string, studio = false) {
  const [local, domain] = normalizeEmail(adminEmail).split("@");
  return `${local.split("+")[0]}+${studio ? "studio" : "architecte"}@${domain}`;
}

async function adminBehind(
  adminId: number | undefined,
  version: number | undefined,
  binding: string | undefined,
  architect: { email: string; role: string; house: boolean },
) {
  if (adminId === undefined) return false;
  const a = await db.user.findUnique({ where: { id: adminId } });
  return (
    !!a &&
    a.active &&
    a.role === "admin" &&
    !refusedAdmin(a) &&
    authReady(a) &&
    (binding ?? "local") === sessionBinding(a) &&
    (version ?? 0) === a.sessionVersion &&
    architect.role === "architect" &&
    architect.email === architectEmailOf(a.email, architect.house)
  );
}

async function architectCredentials(email: string) {
  const password = randomBytes(32).toString("base64url");
  return supabaseEnabled()
    ? { supabaseId: await createSupabaseIdentity(email, password), passwordHash: null }
    : { passwordHash: await hashPassword(password) };
}

export async function switchToArchitect(request: Request, adminId: number, studio = false) {
  const admin = await db.user.findUnique({ where: { id: adminId } });
  const session = await sessions().getSession(request.headers.get("Cookie"));
  if (
    !admin || !admin.active || admin.role !== "admin" || refusedAdmin(admin) || !authReady(admin) ||
    session.get("userId") !== admin.id || (session.get("v") ?? 0) !== admin.sessionVersion ||
    (session.get("auth") ?? "local") !== sessionBinding(admin)
  )
    throw new Response("Réservé à Mikado Deco", { status: 403 });
  // Ne jamais partager les dossiers du compte architecte individuel en ouvrant le Studio.
  const email = architectEmailOf(admin.email, studio);
  let user = await db.user.findUnique({ where: { email } });
  if (user && (user.role !== "architect" || user.house !== studio || (studio && !user.active)))
    throw new Response(
      `Vérifiez le type et l’état du compte ${email} dans Accès.`,
      { status: 409 },
    );
  if (!user) {
    user = await db.user.create({
      data: {
        email,
        name: admin.name,
        role: "architect",
        house: studio,
        identityVerifiedAt: new Date(),
        ...(await architectCredentials(email)),
      },
    });
    await audit({ kind: "account.create", actor: `user:${admin.id}`, ref: user.id, detail: { house: studio, fromAdmin: true } });
  } else if (!user.active || !authReady(user)) {
    const credentials = authReady(user) ? undefined : await architectCredentials(email);
    user = await db.user.update({
      where: { id: user.id, sessionVersion: user.sessionVersion, AND: { supabaseId: user.supabaseId } },
      data: { active: true, ...credentials },
    });
  }
  session.set("userId", user.id);
  session.set("v", user.sessionVersion);
  session.set("auth", sessionBinding(user));
  session.set("admin", admin.id);
  session.set("av", admin.sessionVersion);
  session.set("adminAuth", sessionBinding(admin));
  return redirect("/app", {
    headers: { "Set-Cookie": await sessions().commitSession(session) },
  });
}

export async function switchToAdmin(request: Request) {
  const session = await sessions().getSession(request.headers.get("Cookie"));
  const adminId = session.get("admin");
  const user = await currentUser(request);
  if (!user?.fromAdmin || adminId === undefined)
    throw new Response("Aucune administration à retrouver", { status: 403 });
  session.set("userId", adminId);
  session.set("v", session.get("av") ?? 0);
  session.set("auth", session.get("adminAuth") ?? "local");
  session.unset("admin");
  session.unset("av");
  session.unset("adminAuth");
  return redirect("/app/admin", {
    headers: { "Set-Cookie": await sessions().commitSession(session) },
  });
}

// Ne transmettre que l’origine, jamais le chemin contenant le jeton.
// Avec no-referrer, un POST natif avant l’hydratation envoie Origin: null.
export function passwordLinkHeaders() {
  return { "Referrer-Policy": "strict-origin", "Cache-Control": "private, no-store" };
}

export function assertSameOrigin(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== new URL(request.url).host)
    throw new Response("Origine refusée", { status: 403 });
}

export async function requireUser(request: Request) {
  const user = await currentUser(request);
  if (!user) {
    const u = new URL(request.url);
    throw redirect(
      `/connexion?suite=${encodeURIComponent(u.pathname + u.search)}`,
    );
  }
  assertSameOrigin(request);
  return user;
}

const TIMING_DECOY_HASH =
  "scrypt17$" + Buffer.alloc(16).toString("base64") + "$" + Buffer.alloc(64).toString("base64");

export const THROTTLE = {
  windowMs: 15 * 60_000,
  lockMs: 15 * 60_000,
  perEmail: 5,
  perIp: 20,
};

type Throttle = { failures: number; windowStart: Date; lockedUntil: Date | null };

export function nextThrottle(
  t: Throttle | null,
  limit: number,
  now = new Date(),
): Throttle {
  const fresh = !t || now.getTime() - t.windowStart.getTime() > THROTTLE.windowMs;
  const failures = fresh ? 1 : t.failures + 1;
  return {
    failures,
    windowStart: fresh ? now : t.windowStart,
    lockedUntil:
      failures >= limit
        ? new Date(now.getTime() + THROTTLE.lockMs)
        : (t?.lockedUntil ?? null),
  };
}

export const isLocked = (t: Throttle | null, now = new Date()) =>
  !!t?.lockedUntil && t.lockedUntil > now;

/** Adresse du visiteur ; sur Vercel, x-real-ip est posé par la plateforme. */
export function clientIp(request: Request) {
  return (
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    ""
  ).slice(0, 100);
}

function throttleKeys(request: Request, email: string) {
  const ip = clientIp(request);
  return [
    { key: pseudonym("email", email), limit: THROTTLE.perEmail },
    ...(ip ? [{ key: pseudonym("ip", ip), limit: THROTTLE.perIp }] : []),
  ];
}

type CountedAttempt = { refundOnSuccess: () => Promise<void> };

async function countAttemptAsFailure(
  request: Request,
  email: string,
): Promise<CountedAttempt | null> {
  const keys = throttleKeys(request, email);
  const counted = await db.$transaction(async (tx) => {
    for (const { key } of keys)
      await tx.$executeRaw`INSERT INTO "AuthThrottle" ("key", "failures", "windowStart") VALUES (${key}, 0, now()) ON CONFLICT ("key") DO NOTHING`;
    const rows = await tx.$queryRaw<(Throttle & { key: string })[]>`
      SELECT "key", "failures", "windowStart", "lockedUntil" FROM "AuthThrottle"
      WHERE "key" IN (${Prisma.join(keys.map((k) => k.key))}) ORDER BY "key" FOR UPDATE`;
    if (rows.some((r) => isLocked(r))) return false;
    for (const { key, limit } of keys) {
      const t = rows.find((r) => r.key === key) ?? null;
      await tx.authThrottle.update({ where: { key }, data: nextThrottle(t, limit) });
    }
    return true;
  });
  return counted ? { refundOnSuccess: () => refundAttempt(request, email) } : null;
}

async function refundAttempt(request: Request, email: string) {
  const [mail, ip] = throttleKeys(request, email);
  await db.authThrottle.deleteMany({ where: { key: mail.key } });
  if (ip)
    await db.$executeRaw`UPDATE "AuthThrottle" SET "failures" = GREATEST("failures" - 1, 0),
      "lockedUntil" = CASE WHEN "failures" - 1 < ${ip.limit} THEN NULL ELSE "lockedUntil" END
      WHERE "key" = ${ip.key}`;
}

export class TooManyAttempts extends KeyedError {}

async function passwordMatches(user: User | null, password: string) {
  if (!supabaseEnabled()) return verifyPassword(password, user?.passwordHash || TIMING_DECOY_HASH);
  if (!user?.supabaseId || !user.active || refusedAdmin(user) || Buffer.byteLength(password) > 72)
    return false;
  return verifySupabasePassword({ supabaseId: user.supabaseId, email: user.email }, password);
}

function currentAccount(user: User) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    active: true,
    sessionVersion: user.sessionVersion,
    AND: { supabaseId: user.supabaseId },
  };
}

export async function login(
  request: Request,
  email: string,
  password: string,
  next: string,
) {
  const address = normalizeEmail(email);
  const attempt = await countAttemptAsFailure(request, address);
  if (!attempt)
    throw new TooManyAttempts(
      "Trop d'essais. Réessayez dans un quart d'heure, ou cliquez sur « Mot de passe oublié ? ».",
    );
  const user = await db.user.findUnique({ where: { email: address } });
  const ok = await passwordMatches(user, password);
  if (!user || !user.active || !authReady(user) || !ok || refusedAdmin(user)) {
    if (user?.active && authReady(user))
      await recordAccount(user.id, "login_failed").catch(() => null);
    return null;
  }
  await attempt.refundOnSuccess();
  const signedIn = await db.user.update({
    where: currentAccount(user),
    data: {
      lastLoginAt: new Date(),
      passwordHash: supabaseEnabled() ? null : weakHash(user.passwordHash) ? await hashPassword(password) : undefined,
    },
  });
  await recordAccount(user.id, "login").catch(() => null);
  if (user.role === "admin") await retireOtherAdmins();
  return commitSession(request, signedIn, next);
}

export async function startSession(
  request: Request,
  userId: number,
  next: string,
) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  return commitSession(request, user, next);
}

async function commitSession(request: Request, user: User, next: string) {
  if (!user.active || !authReady(user) || refusedAdmin(user))
    throw new Response("Accès refusé", { status: 403 });
  const session = await sessions().getSession(request.headers.get("Cookie"));
  if (session.get("userId") !== user.id || (session.get("auth") ?? "local") !== sessionBinding(user)) {
    session.unset("admin");
    session.unset("av");
    session.unset("adminAuth");
  }
  session.set("userId", user.id);
  session.set("auth", sessionBinding(user));
  session.set("v", user.sessionVersion);
  const headers = new Headers({ "Set-Cookie": await sessions().commitSession(session) });
  if (isLang(user.locale)) headers.append("Set-Cookie", await langCookie(user.locale));
  return redirect(safeNext(next), { headers });
}

export async function logout(request: Request) {
  const session = await sessions().getSession(request.headers.get("Cookie"));
  return redirect("/connexion", {
    headers: { "Set-Cookie": await sessions().destroySession(session) },
  });
}

export async function logoutEverywhere(request: Request, userId: number) {
  await db.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
  await audit({ kind: "session.logout-all", ref: userId });
  return logout(request);
}

export async function changePassword(
  request: Request,
  userId: number,
  current: string,
  next: string,
) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  const attempt = await countAttemptAsFailure(request, user.email);
  if (!attempt)
    throw new TooManyAttempts(
      "Trop d'essais. Réessayez dans un quart d'heure.",
    );
  if (!user.active || refusedAdmin(user) || !(await passwordMatches(user, current)))
    throw Error("Le mot de passe actuel n'est pas le bon.");
  await attempt.refundOnSuccess();
  const problem = passwordProblem(next);
  if (problem) throw Error(problem);
  if (next === current)
    throw Error("Le nouveau mot de passe est le même que l'actuel.");
  await savePassword(user, next);
  await audit({ kind: "password.change", ref: userId });
  return startSession(request, userId, "/app/compte?mot-de-passe=change");
}

export function safeNext(next: string) {
  return /^\/app(\/|\?|$)/.test(next) ? next : "/app";
}

const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function createInvite(
  userId: number,
  purpose: "activation" | "recovery" = "activation",
) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  await db.$transaction([
    db.invite.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } }),
    db.invite.create({
      data: {
        userId,
        purpose,
        tokenHash: tokenHash(token),
        expiresAt: new Date(now.getTime() + 7 * 86400000),
      },
    }),
  ]);
  return token;
}

export async function findInvite(token: string) {
  const invite = await db.invite.findUnique({
    where: { tokenHash: tokenHash(token) },
    include: { user: true },
  });
  if (
    !invite ||
    invite.usedAt ||
    invite.expiresAt < new Date() ||
    !invite.user.active ||
    refusedAdmin(invite.user) ||
    (invite.purpose !== "recovery" && authReady(invite.user))
  )
    return null;
  return invite;
}

const INVITE_EXPIRED = "Ce lien n'est plus valable. Demandez-en un nouveau à Mikado Pro.";

type OneTimeLinks = {
  updateMany(args: {
    where: { id: string; userId: number; usedAt: null; expiresAt: { gt: Date } };
    data: { usedAt: Date };
  }): Promise<{ count: number }>;
};

async function claimOnce(
  links: OneTimeLinks,
  id: string,
  userId: number,
  now: Date,
  expired: string,
) {
  const claimed = await links.updateMany({
    where: { id, userId, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (claimed.count !== 1) throw Error(expired);
}

export async function acceptInvite(token: string, password: string) {
  const invite = await findInvite(token);
  if (!invite) throw Error(INVITE_EXPIRED);
  const problem = passwordProblem(password);
  if (problem) throw Error(problem);
  await savePassword(invite.user, password, { kind: "invite", id: invite.id });
  await recordAccount(invite.userId, "invite").catch(() => null);
  return invite.userId;
}

export const RESET = {
  validMs: 60 * 60_000,
  perEmail: 3,
  perIp: 10,
  minResponseMs: 1500,
};

function resetKeys(request: Request, email: string) {
  const ip = clientIp(request);
  return [
    { key: pseudonym("reset", email), limit: RESET.perEmail },
    ...(ip ? [{ key: pseudonym("reset-ip", ip), limit: RESET.perIp }] : []),
  ];
}

async function resetLimited(request: Request, email: string) {
  let limited = false;
  for (const { key, limit } of resetKeys(request, email)) {
    const t = await db.authThrottle.findUnique({ where: { key } });
    if (isLocked(t)) {
      limited = true;
      continue;
    }
    const n = nextThrottle(t, limit);
    await db.authThrottle.upsert({
      where: { key },
      create: { key, ...n },
      update: n,
    });
  }
  return limited;
}

export function resetMail(name: string, link: string, lang: Lang = "fr") {
  const t = translator(lang);
  const first = name.trim().split(/\s+/)[0] || name;
  return {
    subject: t("Choisir un nouveau mot de passe"),
    ...renderMail({
      lang,
      preheader: t("Valable une heure, une seule fois."),
      title: t("Bonjour {name}, choisissez un nouveau mot de passe.", { name: first }),
      blocks: [
        { kind: "button", label: t("Choisir un nouveau mot de passe"), href: link },
        { kind: "note", text: `${t("Valable une heure, une seule fois.")} ${t("Pas vous ? Ignorez ce message.")}` },
      ],
    }),
  };
}

export async function requestPasswordReset(request: Request, email: string) {
  const started = Date.now();
  const address = normalizeEmail(email).slice(0, 250);
  try {
    if (!address.includes("@")) return;
    if (await resetLimited(request, address)) return;
    const user = await db.user.findUnique({ where: { email: address } });
    if (!user || !user.active || refusedAdmin(user)) return;
    const token = randomBytes(32).toString("base64url");
    const reset = await db.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: tokenHash(token),
        expiresAt: new Date(Date.now() + RESET.validMs),
      },
    });
    const lang = isLang(user.locale) ? user.locale : await requestLang(request);
    const mail = resetMail(user.name, `${appUrl()}/nouveau-mot-de-passe/${token}`, lang);
    await sendMail({ to: [user.email], ...mail, idempotencyKey: `reset-${reset.id}` });
  } finally {
    const wait = RESET.minResponseMs - (Date.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
}

export async function requestNewInvite(request: Request, email: string) {
  const started = Date.now();
  const address = normalizeEmail(email).slice(0, 250);
  try {
    if (!address.includes("@")) return;
    if (await resetLimited(request, address)) return;
    const user = await db.user.findUnique({ where: { email: address } });
    if (!user || !user.active || authReady(user) || refusedAdmin(user)) return;
    const owner = user.officeId
      ? await db.user.findFirst({
          where: { id: user.officeId, active: true },
          select: { id: true, email: true, name: true, locale: true },
        })
      : null;
    const where = owner
      ? `${appUrl()}/app/cabinet`
      : `${appUrl()}/app/utilisateurs?compte=${user.id}#compte-${user.id}`;
    // Le bureau lit sa langue ; Mikado Deco garde le français.
    const t = translator(owner && isLang(owner.locale) ? owner.locale : "fr");
    const title = t("{name} demande une nouvelle invitation", { name: user.name });
    await sendMail({
      to: [owner?.email ?? mikadoAlertEmail()],
      subject: title,
      replyTo: user.email,
      ...renderMail({
        lang: t.lang,
        preheader: t("Son invitation n'est plus valable."),
        title,
        lead: t("{email} n'a pas pu ouvrir son accès : son invitation n'est plus valable.", { email: user.email }),
        blocks: [
          { kind: "button", label: owner ? t("Renvoyer depuis Mon bureau") : t("Ouvrir sa fiche"), href: where },
          { kind: "note", text: t("Vous n'attendez pas cette personne ? Ignorez ce message.") },
        ],
      }),
      idempotencyKey: `reinvite-ask-${user.id}-${new Date().toISOString().slice(0, 10)}`,
    });
    await audit({ kind: "invite.reask", ref: user.id, detail: { office: owner ? owner.id : null } });
  } finally {
    const wait = RESET.minResponseMs - (Date.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
}

export async function findPasswordReset(token: string) {
  const reset = await db.passwordReset.findUnique({
    where: { tokenHash: tokenHash(token) },
    include: { user: true },
  });
  if (
    !reset ||
    reset.usedAt ||
    reset.expiresAt < new Date() ||
    !reset.user.active ||
    refusedAdmin(reset.user)
  )
    return null;
  return reset;
}

const EXPIRED = "Ce lien n'est plus valable. Demandez-en un nouveau depuis « Mot de passe oublié ? ».";

export async function completePasswordReset(token: string, password: string) {
  const reset = await findPasswordReset(token);
  if (!reset) throw Error(EXPIRED);
  const problem = passwordProblem(password);
  if (problem) throw Error(problem);
  await savePassword(reset.user, password, { kind: "reset", id: reset.id });
  await recordAccount(reset.userId, "login").catch(() => null);
  return reset.userId;
}

async function savePassword(user: User, password: string, link?: { kind: "invite" | "reset"; id: string }) {
  const remote = supabaseEnabled();
  const passwordHash = remote ? null : await hashPassword(password);
  const expired = link?.kind === "invite" ? INVITE_EXPIRED : EXPIRED;
  await db.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { ...currentAccount(user), passwordHash: user.passwordHash },
      data: {
        passwordHash,
        lastLoginAt: link?.kind === "reset" ? new Date() : undefined,
        sessionVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw Error(expired);
    const now = new Date();
    if (link) {
      const links = link.kind === "invite" ? tx.invite : tx.passwordReset;
      await claimOnce(links, link.id, user.id, now, expired);
    }
    const close = { where: { userId: user.id, usedAt: null }, data: { usedAt: now } };
    await tx.invite.updateMany(close);
    await tx.passwordReset.updateMany(close);
    await tx.authThrottle.deleteMany({ where: { key: pseudonym("email", user.email) } });
    if (!remote) return;
    if (user.supabaseId) {
      await updateSupabasePassword({ supabaseId: user.supabaseId, email: user.email }, password);
    } else {
      const supabaseId = await createSupabaseIdentity(user.email, password);
      await tx.user.update({ where: { id: user.id }, data: { supabaseId } });
    }
  }, { timeout: 20_000 });
}
