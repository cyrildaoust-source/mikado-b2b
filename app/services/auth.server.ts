import { createCookieSessionStorage, redirect } from "react-router";
import { renderMail } from "./mail-layout.server";
import { isLang, translator, type Lang } from "../i18n/core";
import { langCookie, requestLang } from "../i18n/lang.server";
import { audit } from "./audit-log.server";
import { pseudonym } from "./pseudonym.server";
import { isKeyOf } from "../domain/one-of";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import db from "../db.server";
import { recordAccount } from "./activity.server";
import { appUrl, mikadoAlertEmail, sendMail } from "./mail.server";
import { KeyedError } from "../lib/keyed-error";
import { UserRefusal } from "../domain/refusal";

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
  /**
   * Comptes boutique (Cyril, 06/12/2026) : l'équipe Mikado Deco partage ses
   * devis. Identifiants de tous les comptes boutique, le sien compris ; absent
   * pour un architecte.
   */
  team?: number[];
  /**
   * Compte architecte ouvert depuis l'administration (Cyril, 12/12/2026) :
   * le menu propose d'y revenir. Rien d'autre ne change à l'écran.
   */
  fromAdmin?: true;
};

/** Tous les comptes boutique, actifs ou non : les devis d'un ancien membre restent visibles. */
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

/**
 * admin et av : session du compte architecte de Mikado Deco ouverte depuis
 * l'administration, avec la version de session de l'administrateur.
 */
type SessionData = { userId: number; v: number; admin: number; av: number };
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

/** Empreinte au coût d'avant : à refaire quand le mot de passe est connu. */
export const weakHash = (stored: string | null) => !!stored?.startsWith("scrypt$");

export function passwordProblem(password: string) {
  if (password.length < 10)
    return "Le mot de passe doit contenir au moins 10 caractères.";
  if (password.length > 200) return "Mot de passe trop long.";
  return null;
}

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

/**
 * Une seule adresse ouvre l'interface Mikado Deco (Cyril, 03/12/2026) :
 * ADMIN_EMAIL, sinon BOOTSTRAP_ADMIN_EMAIL (l'adresse du premier accès, qui
 * sert aussi de secours). Aucune autre, jamais.
 */
export function ownerEmail(): string | null {
  const raw = process.env.ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL || "";
  return raw.trim() ? normalizeEmail(raw) : null;
}

/**
 * Ce compte administrateur est-il admis ? En production sans adresse
 * configurée : aucun (refus par défaut). En local et en test, sans adresse,
 * les comptes administrateurs restent utilisables.
 */
export function adminAllowed(email: string) {
  const owner = ownerEmail();
  if (!owner) return process.env.NODE_ENV !== "production";
  return normalizeEmail(email) === owner;
}

/** Compte administrateur qui n'est pas celui de Cyril : refusé partout. */
export const refusedAdmin = (u: { role: string; email: string }) =>
  u.role === "admin" && !adminAllowed(u.email);

/**
 * Retire l'accès à tout autre compte administrateur (désactivé, jamais
 * supprimé). Sans adresse configurée, ne touche à rien.
 */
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
  if (typeof id !== "number") return null;
  const user = await db.user.findUnique({ where: { id } });
  if (!user || !user.active || !user.passwordHash || refusedAdmin(user))
    return null;
  // Constat 45 : une session ouverte avant un changement de mot de passe ou une
  // déconnexion globale ne vaut plus. Cookie sans version : version 0.
  if ((session.get("v") ?? 0) !== user.sessionVersion) return null;
  const adminId = session.get("admin");
  if (adminId !== undefined && !(await adminBehind(adminId, session.get("av"), user)))
    return null;
  const team = await houseTeam(user);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role === "admin" ? "admin" : "architect",
    ...(team ? { team } : {}),
    ...(adminId !== undefined ? { fromAdmin: true as const } : {}),
  };
}

/**
 * Compte architecte de Mikado Deco (Cyril, 12/12/2026) : un compte architecte
 * ordinaire, à l'adresse de l'administrateur suivie de « +architecte ». Cyril
 * y voit l'outil exactement comme une architecte le voit.
 */
export function architectEmailOf(adminEmail: string) {
  const [local, domain] = normalizeEmail(adminEmail).split("@");
  return `${local.split("+")[0]}+architecte@${domain}`;
}

/**
 * L'administrateur derrière une session « compte architecte » est-il encore
 * valable ? Désactivé, déconnecté partout ou remplacé : la session tombe.
 */
async function adminBehind(
  adminId: unknown,
  version: unknown,
  architect: { email: string },
) {
  if (typeof adminId !== "number") return false;
  const a = await db.user.findUnique({ where: { id: adminId } });
  return (
    !!a &&
    a.active &&
    a.role === "admin" &&
    !refusedAdmin(a) &&
    (version ?? 0) === a.sessionVersion &&
    architect.email === architectEmailOf(a.email)
  );
}

/**
 * Passe de l'administration au compte architecte de Mikado Deco, créé à la
 * première fois comme n'importe quel accès architecte (ni compte Mikado
 * Studio, ni droits d'administration).
 */
export async function switchToArchitect(request: Request, adminId: number) {
  const admin = await db.user.findUnique({ where: { id: adminId } });
  if (!admin || !admin.active || admin.role !== "admin" || refusedAdmin(admin))
    throw new Response("Réservé à Mikado Deco", { status: 403 });
  const email = architectEmailOf(admin.email);
  let user = await db.user.findUnique({ where: { email } });
  if (user && (user.role !== "architect" || user.house))
    throw new Response(
      `${email} n'est pas un accès architecte : corrigez-le dans Accès.`,
      { status: 409 },
    );
  if (!user) {
    user = await db.user.create({
      data: {
        email,
        name: admin.name,
        role: "architect",
        // Créé par Mikado Deco : rattachement vérifié (constat 61).
        identityVerifiedAt: new Date(),
        // Mot de passe inconnu de tous : on y entre depuis l'administration,
        // ou par « Mot de passe oublié ? » à cette adresse.
        passwordHash: await hashPassword(randomBytes(32).toString("base64url")),
      },
    });
    await audit({ kind: "account.create", actor: `user:${admin.id}`, ref: user.id, detail: { house: false, fromAdmin: true } });
  } else if (!user.active || !user.passwordHash) {
    user = await db.user.update({
      where: { id: user.id },
      data: {
        active: true,
        ...(user.passwordHash
          ? {}
          : { passwordHash: await hashPassword(randomBytes(32).toString("base64url")) }),
      },
    });
  }
  const session = await sessions().getSession(request.headers.get("Cookie"));
  session.set("userId", user.id);
  session.set("v", user.sessionVersion);
  session.set("admin", admin.id);
  session.set("av", admin.sessionVersion);
  return redirect("/app", {
    headers: { "Set-Cookie": await sessions().commitSession(session) },
  });
}

/** Retour à l'administration depuis le compte architecte de Mikado Deco. */
export async function switchToAdmin(request: Request) {
  const session = await sessions().getSession(request.headers.get("Cookie"));
  const adminId = session.get("admin");
  const user = await currentUser(request);
  if (!user?.fromAdmin || typeof adminId !== "number")
    throw new Response("Aucune administration à retrouver", { status: 403 });
  session.set("userId", adminId);
  session.set("v", session.get("av") ?? 0);
  session.unset("admin");
  session.unset("av");
  return redirect("/app", {
    headers: { "Set-Cookie": await sessions().commitSession(session) },
  });
}

export function assertSameOrigin(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== new URL(request.url).host)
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

// Empreinte factice : un e-mail inconnu coûte le même calcul qu'un vrai compte,
// la durée de la réponse ne dit pas si l'adresse existe.
const DUMMY_HASH =
  "scrypt17$" + Buffer.alloc(16).toString("base64") + "$" + Buffer.alloc(64).toString("base64");

/** Limitation des essais de connexion (fenêtre de 15 minutes). */
export const THROTTLE = {
  windowMs: 15 * 60_000,
  lockMs: 15 * 60_000,
  perEmail: 5,
  perIp: 20,
};

type Throttle = { failures: number; windowStart: Date; lockedUntil: Date | null };

/** État après un échec : compteur remis à zéro hors fenêtre, verrou au seuil. */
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

/**
 * Compte l'essai AVANT de vérifier le mot de passe, sous verrou de ligne :
 * cent essais envoyés en même temps ne passent plus tous le contrôle avant
 * que le premier échec soit écrit (audit du 12/12/2026). Refuse sans compter
 * si une clé est déjà verrouillée. Rend la fonction qui rend l'essai quand le
 * mot de passe est bon.
 */
async function reserveAttempt(request: Request, email: string) {
  const keys = throttleKeys(request, email);
  const allowed = await db.$transaction(async (tx) => {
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
  return allowed;
}

/** Mot de passe bon : le compteur de l'adresse tombe, l'essai est rendu à l'IP. */
async function releaseAttempt(request: Request, email: string) {
  const [mail, ip] = throttleKeys(request, email);
  await db.authThrottle.deleteMany({ where: { key: mail.key } });
  if (ip)
    await db.$executeRaw`UPDATE "AuthThrottle" SET "failures" = GREATEST("failures" - 1, 0),
      "lockedUntil" = CASE WHEN "failures" - 1 < ${ip.limit} THEN NULL ELSE "lockedUntil" END
      WHERE "key" = ${ip.key}`;
}

export class TooManyAttempts extends KeyedError {}

export async function login(
  request: Request,
  email: string,
  password: string,
  next: string,
) {
  const address = normalizeEmail(email);
  if (!(await reserveAttempt(request, address)))
    throw new TooManyAttempts(
      "Trop d'essais. Réessayez dans un quart d'heure, ou cliquez sur « Mot de passe oublié ? ».",
    );
  const user = await db.user.findUnique({ where: { email: address } });
  const ok = await verifyPassword(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !user.active || !user.passwordHash || !ok || refusedAdmin(user)) {
    // Suivi : un compte existant qui n'arrive pas à se connecter.
    if (user?.active && user.passwordHash)
      await recordAccount(user.id, "login_failed").catch(() => null);
    return null;
  }
  await releaseAttempt(request, address);
  await db.user.update({
    where: { id: user.id },
    data: {
      lastLoginAt: new Date(),
      ...(weakHash(user.passwordHash) ? { passwordHash: await hashPassword(password) } : {}),
    },
  });
  await recordAccount(user.id, "login").catch(() => null);
  if (user.role === "admin") await retireOtherAdmins();
  return startSession(request, user.id, next);
}

export async function startSession(
  request: Request,
  userId: number,
  next: string,
) {
  const session = await sessions().getSession(request.headers.get("Cookie"));
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { sessionVersion: true, locale: true },
  });
  // Une connexion, une activation ou un nouveau mot de passe ouvre une session
  // à soi : le passage par l'administration ne la suit pas.
  if (session.get("userId") !== userId) {
    session.unset("admin");
    session.unset("av");
  }
  session.set("userId", userId);
  session.set("v", user.sessionVersion);
  const headers = new Headers({ "Set-Cookie": await sessions().commitSession(session) });
  // Langue du compte (13/12/2026) : retrouvée à la connexion, sur tout appareil.
  if (isLang(user.locale)) headers.append("Set-Cookie", await langCookie(user.locale));
  return redirect(safeNext(next), { headers });
}

export async function logout(request: Request) {
  const session = await sessions().getSession(request.headers.get("Cookie"));
  return redirect("/connexion", {
    headers: { "Set-Cookie": await sessions().destroySession(session) },
  });
}

/**
 * « Déconnecter tous les appareils » (constat 45) : toutes les sessions du
 * compte tombent, y compris celle-ci.
 */
export async function logoutEverywhere(request: Request, userId: number) {
  await db.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
  await audit({ kind: "session.logout-all", ref: userId });
  return logout(request);
}

/**
 * Changement de mot de passe une fois connecté (Cyril, 09/12/2026). Le
 * mot de passe actuel est exigé, avec les mêmes limites d'essais que la
 * connexion. Les autres appareils sont déconnectés ; celui-ci garde sa
 * session, renouvelée à la nouvelle version.
 */
export async function changePassword(
  request: Request,
  userId: number,
  current: string,
  next: string,
) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await reserveAttempt(request, user.email)))
    throw new TooManyAttempts(
      "Trop d'essais. Réessayez dans un quart d'heure.",
    );
  if (!(await verifyPassword(current, user.passwordHash)))
    throw Error("Le mot de passe actuel n'est pas le bon.");
  await releaseAttempt(request, user.email);
  const problem = passwordProblem(next);
  if (problem) throw Error(problem);
  if (next === current)
    throw Error("Le nouveau mot de passe est le même que l'actuel.");
  await db.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(next),
      sessionVersion: { increment: 1 },
    },
  });
  await db.authThrottle.deleteMany({ where: { key: pseudonym("email", user.email) } });
  await audit({ kind: "password.change", ref: userId });
  return startSession(request, userId, "/app/compte?mot-de-passe=change");
}

export function safeNext(next: string) {
  return /^\/app(\/|\?|$)/.test(next) ? next : "/app";
}

const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

/**
 * Invitation à usage unique, valable 7 jours. Le lien n'est montré qu'une fois.
 * Émettre un lien révoque tous les liens encore ouverts du même compte
 * (audit, constat 62) : seul le dernier fonctionne. Une activation ne pose
 * qu'un premier mot de passe ; seul un lien « recovery », émis volontairement,
 * remplace un mot de passe existant.
 */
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
    // Compte déjà activé : une invitation d'activation ne sert plus.
    (invite.purpose !== "recovery" && invite.user.passwordHash)
  )
    return null;
  return invite;
}

const INVITE_EXPIRED = "Ce lien n'est plus valable. Demandez-en un nouveau à Mikado Pro.";

export async function acceptInvite(token: string, password: string) {
  const invite = await findInvite(token);
  if (!invite) throw Error(INVITE_EXPIRED);
  const problem = passwordProblem(password);
  if (problem) throw Error(problem);
  const passwordHash = await hashPassword(password);
  const now = new Date();
  await db.$transaction(async (tx) => {
    // Usage unique, même avec deux envois simultanés : seule la requête qui
    // marque le lien encore libre et valable continue.
    const claimed = await tx.invite.updateMany({
      where: { id: invite.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) throw Error(INVITE_EXPIRED);
    // Tous les autres liens du compte se ferment.
    await tx.invite.updateMany({
      where: { userId: invite.userId, usedAt: null },
      data: { usedAt: now },
    });
    await tx.passwordReset.updateMany({
      where: { userId: invite.userId, usedAt: null },
      data: { usedAt: now },
    });
    const done = await tx.user.updateMany({
      // Activation : seulement si aucun mot de passe n'a été posé entre-temps.
      where:
        invite.purpose === "recovery"
          ? { id: invite.userId, active: true }
          : { id: invite.userId, active: true, passwordHash: null },
      // Nouveau mot de passe : les autres sessions du compte tombent (constat 45).
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
    if (done.count !== 1) throw Error(INVITE_EXPIRED);
  });
  await recordAccount(invite.userId, "invite").catch(() => null);
  return invite.userId;
}

/**
 * Mot de passe oublié (Cyril, 04/12/2026). Le lien part à l'adresse du compte,
 * vaut une heure et sert une seule fois. La réponse à l'écran est la même que
 * l'adresse ait un compte ou non.
 */
export const RESET = {
  validMs: 60 * 60_000,
  /** Demandes par adresse, puis par adresse IP, sur la fenêtre de THROTTLE. */
  perEmail: 3,
  perIp: 10,
  /** Durée minimale de la réponse : envoyer un e-mail ne se voit pas au chrono. */
  minResponseMs: 1500,
};

function resetKeys(request: Request, email: string) {
  const ip = clientIp(request);
  return [
    { key: pseudonym("reset", email), limit: RESET.perEmail },
    ...(ip ? [{ key: pseudonym("reset-ip", ip), limit: RESET.perIp }] : []),
  ];
}

/** Compte une demande ; vrai si l'adresse ou l'IP a dépassé son quota. */
async function resetLimited(request: Request, email: string) {
  let limited = false;
  for (const { key, limit } of resetKeys(request, email)) {
    const t = await db.authThrottle.findUnique({ where: { key } });
    if (isLocked(t)) {
      limited = true;
      continue;
    }
    const n = nextThrottle(t, limit);
    // Le seuil compte la demande qui l'atteint : la 3e part, la 4e non.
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

/** Crée le lien et l'envoie si l'adresse a un compte actif. Ne dit jamais lequel. */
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
    // Langue du compte, sinon celle de la page d'où vient la demande (13/12/2026).
    const lang = isLang(user.locale) ? user.locale : await requestLang(request);
    const mail = resetMail(user.name, `${appUrl()}/nouveau-mot-de-passe/${token}`, lang);
    await sendMail({ to: [user.email], ...mail, idempotencyKey: `reset-${reset.id}` });
  } finally {
    const wait = RESET.minResponseMs - (Date.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
}

/**
 * Constat 05 : invitation expirée. Réponse neutre, même délai que la
 * récupération du mot de passe, même quota. Aucun lien n'est envoyé à
 * l'adresse saisie : la personne qui gère le bureau (ou Mikado Deco) est
 * prévenue et renvoie l'invitation si elle le veut.
 */
export async function requestNewInvite(request: Request, email: string) {
  const started = Date.now();
  const address = normalizeEmail(email).slice(0, 250);
  try {
    if (!address.includes("@")) return;
    if (await resetLimited(request, address)) return;
    const user = await db.user.findUnique({ where: { email: address } });
    // Seulement un compte jamais activé : un compte actif passe par le mot de passe oublié.
    if (!user || !user.active || user.passwordHash || refusedAdmin(user)) return;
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

/** Pose le nouveau mot de passe et ferme tous les liens en cours du compte. */
export async function completePasswordReset(token: string, password: string) {
  const reset = await findPasswordReset(token);
  if (!reset) throw Error(EXPIRED);
  const problem = passwordProblem(password);
  if (problem) throw Error(problem);
  const passwordHash = await hashPassword(password);
  const now = new Date();
  await db.$transaction(async (tx) => {
    // Usage unique même si le lien est ouvert deux fois en même temps.
    const claimed = await tx.passwordReset.updateMany({
      where: { id: reset.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) throw Error(EXPIRED);
    await tx.passwordReset.updateMany({
      where: { userId: reset.userId, usedAt: null },
      data: { usedAt: now },
    });
    // Un lien d'invitation ou de secours encore ouvert remplacerait le
    // nouveau mot de passe : il tombe aussi.
    await tx.invite.updateMany({
      where: { userId: reset.userId, usedAt: null },
      data: { usedAt: now },
    });
    await tx.user.update({
      where: { id: reset.userId },
      data: { passwordHash, lastLoginAt: now, sessionVersion: { increment: 1 } },
    });
    // Le compte prouvé par l'e-mail n'a plus à attendre la fin d'un verrou.
    await tx.authThrottle.deleteMany({
      where: { key: pseudonym("email", reset.user.email) },
    });
  });
  await recordAccount(reset.userId, "login").catch(() => null);
  return reset.userId;
}
