import db from "../db.server";
import { lastActivity } from "../domain/access-state";
import { lossCounts, lossLabel } from "../domain/loss";
import type { SessionUser } from "./auth.server";
import {
  RETENTION_MONTHS,
  WINDOW_DAYS,
  cleanPath,
  continues,
  deviceOf,
  funnel,
  halt,
  journeySteps,
  reached,
  signals,
  topPages,
  trail,
  visitDates,
  visitMs,
  type Journey,
} from "../domain/activity";

/**
 * Suivi d'usage de l'outil pro. Seuls les comptes architecte sont suivis :
 * ni l'équipe Mikado Deco, ni la démonstration. Rien n'est enregistré du
 * contenu saisi, ni l'adresse IP.
 */
export const tracked = (user: SessionUser | null) =>
  !!user && user.role !== "admin";

export type Ping = { kind: "page" | "beat" | "error"; path: string; detail?: string };

/** Lit le signal envoyé par l'onglet ; null s'il est mal formé. */
export function readPing(body: unknown): Ping | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.kind !== "page" && b.kind !== "beat" && b.kind !== "error") return null;
  const path = cleanPath(b.path);
  if (!path) return null;
  const detail =
    b.kind === "error" && /^\d{3}$/.test(String(b.detail ?? ""))
      ? String(b.detail)
      : "";
  return { kind: b.kind, path, detail };
}

/**
 * Enregistre un signal : prolonge la visite en cours ou en ouvre une, et note
 * la page ou l'erreur. Le simple battement ne crée pas d'événement.
 */
export async function recordPing(
  userId: number,
  ping: Ping,
  userAgent: string,
  now = new Date(),
) {
  const current = await db.proVisit.findFirst({
    where: { userId },
    orderBy: { lastSeenAt: "desc" },
  });
  const page = ping.kind === "page";
  const live = current && continues(current.lastSeenAt, now) ? current : null;
  // Un battement seul n'ouvre pas de visite.
  if (ping.kind === "beat" && !live) return null;
  const visit = live
    ? await db.proVisit.update({
        where: { id: live.id },
        data: {
          lastSeenAt: now,
          ...(page ? { pages: { increment: 1 }, exitPath: ping.path } : {}),
        },
      })
    : await db.proVisit.create({
        data: {
          userId,
          startedAt: now,
          lastSeenAt: now,
          device: deviceOf(userAgent),
          pages: page ? 1 : 0,
          exitPath: ping.path,
        },
      });
  if (ping.kind !== "beat")
    await db.proEvent.create({
      data: {
        userId,
        visitId: visit.id,
        kind: ping.kind,
        path: ping.path,
        detail: ping.detail || "",
        at: now,
      },
    });
  return visit;
}

/** Connexion, échec de connexion ou compte ouvert par l'invitation. */
export async function recordAccount(
  userId: number,
  kind: "login" | "login_failed" | "invite",
  now = new Date(),
) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (!user || user.role === "admin") return;
  await db.proEvent.create({ data: { userId, kind, at: now } });
}

/** Efface le suivi de plus de 12 mois (tâche quotidienne). */
export async function purgeActivity(now = new Date()) {
  const before = new Date(now);
  before.setMonth(before.getMonth() - RETENTION_MONTHS);
  const [events, visits] = await db.$transaction([
    db.proEvent.deleteMany({ where: { at: { lt: before } } }),
    db.proVisit.deleteMany({ where: { lastSeenAt: { lt: before } } }),
  ]);
  return events.count + visits.count;
}

/**
 * Traces anti-abus (audit, constat 65). Les compteurs de connexion et de
 * récupération ne servent que quelques heures : effacés après 7 jours sans
 * verrou en cours. L'empreinte d'IP d'une demande d'accès ne sert qu'au quota
 * d'une heure : vidée après 30 jours. Les demandes elles-mêmes restent (preuve
 * de l'ouverture d'un compte ou d'un refus) : leur durée est à fixer.
 *
 * Liens à usage unique (audit du 12/12/2026) : 30 jours après leur
 * expiration, les demandes de confirmation d'accord (e-mail, IP, saisie du
 * client final), les liens de mot de passe oublié et les invitations jamais
 * utilisées sont effacés. L'accord lui-même garde sa preuve dans la décision ;
 * une invitation utilisée reste (date d'activation du compte).
 */
export const SECURITY_RETENTION = { throttleDays: 7, requestIpDays: 30, linkDays: 30 };
export async function purgeSecurityTraces(now = new Date()) {
  const days = (n: number) => new Date(now.getTime() - n * 86400_000);
  const [throttles, ips, accepts, resets, invites] = await db.$transaction([
    db.authThrottle.deleteMany({
      where: {
        windowStart: { lt: days(SECURITY_RETENTION.throttleDays) },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
    }),
    db.referralRequest.updateMany({
      where: { createdAt: { lt: days(SECURITY_RETENTION.requestIpDays) }, ip: { not: "" } },
      data: { ip: "" },
    }),
    db.acceptanceRequest.deleteMany({
      where: { expiresAt: { lt: days(SECURITY_RETENTION.linkDays) } },
    }),
    db.passwordReset.deleteMany({
      where: { expiresAt: { lt: days(SECURITY_RETENTION.linkDays) } },
    }),
    db.invite.deleteMany({
      where: { usedAt: null, expiresAt: { lt: days(SECURITY_RETENTION.linkDays) } },
    }),
  ]);
  return throttles.count + ips.count + accepts.count + resets.count + invites.count;
}

// --------------------------------------------------------------------------
// Lecture pour Mikado Deco
// --------------------------------------------------------------------------

const min = (a: Date | null, b: Date | null | undefined) =>
  !b ? a : !a || b < a ? b : a;

function hasProducts(state: string) {
  try {
    const s = JSON.parse(state) as { groups?: unknown[]; extras?: unknown[] };
    return (s.groups?.length || 0) + (s.extras?.length || 0) > 0;
  } catch {
    return false;
  }
}

type Architect = {
  id: number;
  name: string;
  email: string;
  active: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
  firm: { name: string } | null;
};

/** Parcours de chaque architecte, à partir du suivi et des devis eux-mêmes. */
async function journeys(shop: string, users: Architect[]) {
  const ids = users.map((u) => u.id);
  const [invites, accountEvents, catalogue, quotes] = await Promise.all([
    db.invite.findMany({
      where: { userId: { in: ids }, usedAt: { not: null } },
      select: { userId: true, usedAt: true },
    }),
    db.proEvent.groupBy({
      by: ["userId"],
      where: { userId: { in: ids }, kind: { in: ["login", "invite"] } },
      _min: { at: true },
    }),
    db.proEvent.groupBy({
      by: ["userId"],
      where: {
        userId: { in: ids },
        kind: "page",
        path: { startsWith: "/app/catalogue" },
      },
      _min: { at: true },
    }),
    db.quote.findMany({
      where: { shop, ownerId: { in: ids } },
      select: {
        ownerId: true,
        createdAt: true,
        updatedAt: true,
        state: true,
        status: true,
        revisions: {
          where: { publishedNumber: { not: null } },
          select: { createdAt: true, issuedAt: true },
        },
        shares: { select: { createdAt: true, firstViewedAt: true } },
        deliveredAt: true,
        brandOrders: { select: { orderedAt: true } },
        decisions: {
          select: {
            acceptedAt: true,
            architectSignedAt: true,
            invoicedAt: true,
            paidAt: true,
            status: true,
          },
        },
      },
    }),
  ]);
  // Devis créés sur la fenêtre affichée (relecture du 14/12/2026, constat 17) :
  // le chiffre de la page suit la même période que les visites.
  const since = Date.now() - WINDOW_DAYS * 86_400_000;
  const out = new Map<number, { journey: Journey; emptyQuotes: number; quotes: number; recentQuotes: number }>();
  for (const u of users) {
    let opened: Date | null = null;
    for (const i of invites) if (i.userId === u.id) opened = min(opened, i.usedAt);
    opened = min(opened, accountEvents.find((e) => e.userId === u.id)?._min.at);
    // Compte ouvert avant le suivi : la dernière connexion connue en tient lieu.
    opened ??= u.lastLoginAt;
    const j: Journey = {
      invited: u.createdAt,
      opened,
      catalogue: catalogue.find((e) => e.userId === u.id)?._min.at ?? null,
      quote: null,
      product: null,
      pdf: null,
      link: null,
      viewed: null,
      accepted: null,
      signed: null,
      invoiced: null,
      ordered: null,
      delivered: null,
      paid: null,
    };
    let emptyQuotes = 0,
      count = 0,
      recent = 0;
    for (const q of quotes) {
      if (q.ownerId !== u.id) continue;
      if (q.status === "deleted") continue;
      count++;
      if (q.createdAt.getTime() >= since) recent++;
      j.quote = min(j.quote, q.createdAt);
      let pdf: Date | null = null;
      for (const r of q.revisions) pdf = min(pdf, r.issuedAt ?? r.createdAt);
      j.pdf = min(j.pdf, pdf);
      // Date des produits : au plus tard le premier PDF du devis.
      if (hasProducts(q.state)) j.product = min(j.product, pdf ?? q.updatedAt);
      else emptyQuotes++;
      for (const s of q.shares) {
        j.link = min(j.link, s.createdAt);
        j.viewed = min(j.viewed, s.firstViewedAt);
      }
      for (const d of q.decisions) {
        j.accepted = min(j.accepted, d.acceptedAt);
        j.signed = min(j.signed, d.architectSignedAt);
        // Une décision rouverte n'a plus de suite.
        if (d.status === "reopened") continue;
        j.invoiced = min(j.invoiced, d.invoicedAt);
        j.paid = min(j.paid, d.paidAt);
      }
      if (q.decisions.some((d) => d.status !== "reopened")) {
        for (const o of q.brandOrders) j.ordered = min(j.ordered, o.orderedAt);
        j.delivered = min(j.delivered, q.deliveredAt);
      }
    }
    out.set(u.id, { journey: j, emptyQuotes, quotes: count, recentQuotes: recent });
  }
  return out;
}

async function architects(where: { id?: number } = {}) {
  return db.user.findMany({
    where: { role: { not: "admin" }, ...where },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      active: true,
      createdAt: true,
      lastLoginAt: true,
      firm: { select: { name: true } },
      // Un collègue porte la fiche du bureau qu'il a rejoint.
      office: { select: { firm: { select: { name: true } } } },
    },
  });
}

/** Vue d'ensemble : une ligne par architecte et le parcours de toutes. */
export async function activityOverview(shop: string, now = new Date()) {
  const users = await architects();
  const ids = users.map((u) => u.id);
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const [paths, visits, lastVisits, incidents, lastQuotes, touched] = await Promise.all([
    journeys(shop, users),
    db.proVisit.findMany({
      where: { userId: { in: ids }, lastSeenAt: { gte: since } },
      select: { userId: true, startedAt: true, lastSeenAt: true },
    }),
    db.proVisit.groupBy({
      by: ["userId"],
      where: { userId: { in: ids } },
      _max: { lastSeenAt: true },
    }),
    db.proEvent.groupBy({
      by: ["userId", "kind"],
      where: {
        userId: { in: ids },
        kind: { in: ["error", "login_failed"] },
        at: { gte: since },
      },
      _count: { _all: true },
    }),
    // Un seul critère d'activité, celui de la page Architectes (« Actif le … ») :
    // visite, connexion ou devis, le plus récent (relecture 6, défaut 9).
    db.quote.groupBy({
      by: ["ownerId"],
      where: { shop, ownerId: { in: ids } },
      _max: { updatedAt: true },
    }),
    // Devis modifiés sur la fenêtre : une présence sans session suivie
    // compte comme une visite (relecture 7, défaut 5).
    db.quote.findMany({
      where: { shop, ownerId: { in: ids }, updatedAt: { gte: since } },
      select: { ownerId: true, updatedAt: true },
    }),
  ]);
  const rows = users.map((u) => {
    const mine = visits.filter((v) => v.userId === u.id);
    const presence = [u.lastLoginAt, ...touched.filter((q) => q.ownerId === u.id).map((q) => q.updatedAt)];
    const visitCount = visitDates(mine, presence, now).filter((d) => d >= since).length;
    const time = mine.reduce((n, v) => n + visitMs(v), 0);
    const seenAt = [
      lastVisits.find((v) => v.userId === u.id)?._max.lastSeenAt,
      lastActivity({
        lastLoginAt: u.lastLoginAt,
        lastQuoteAt: lastQuotes.find((q) => q.ownerId === u.id)?._max.updatedAt ?? null,
      }),
    ].filter((d): d is Date => !!d);
    const lastSeen = seenAt.length ? new Date(Math.max(...seenAt.map((d) => d.getTime()))) : null;
    const count = (kind: string) =>
      incidents.find((i) => i.userId === u.id && i.kind === kind)?._count
        ._all ?? 0;
    const p = paths.get(u.id)!;
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      firm: u.firm?.name || u.office?.firm?.name || "",
      active: u.active,
      lastSeen,
      visits: visitCount,
      time,
      quotes: p.quotes,
      reached: reached(p.journey),
      steps: journeySteps(p.journey),
      halt: halt(p.journey, now),
      signals: signals({
        journey: p.journey,
        lastSeen,
        errors: count("error"),
        failedLogins: count("login_failed"),
        emptyQuotes: p.emptyQuotes,
        now,
      }),
    };
  });
  const active = rows.filter((r) => r.active);
  return {
    rows,
    losses: await lostQuotes(shop, ids, since),
    funnel: funnel(active.map((r) => paths.get(r.id)!.journey)),
    totals: {
      accounts: active.length,
      seen: active.filter(
        (r) => r.lastSeen && r.lastSeen.getTime() >= since.getTime(),
      ).length,
      visits: active.reduce((n, r) => n + r.visits, 0),
      time: active.reduce((n, r) => n + r.time, 0),
      quotes: active.reduce((n, r) => n + r.quotes, 0),
      recentQuotes: active.reduce((n, r) => n + (paths.get(r.id)?.recentQuotes ?? 0), 0),
    },
  };
}

/**
 * Devis perdus des architectes et leurs motifs (14/12/2026) : compte depuis le
 * début et sur la fenêtre, et les derniers avec leur précision.
 */
async function lostQuotes(shop: string, ids: number[], since: Date) {
  const lost = await db.quote.findMany({
    where: { shop, ownerId: { in: ids }, lostReason: { not: null } },
    orderBy: { lostAt: "desc" },
    select: {
      id: true,
      number: true,
      title: true,
      lostReason: true,
      lostNote: true,
      lostAt: true,
      owner: { select: { name: true } },
    },
  });
  const rows = lost.map((q) => ({ reason: q.lostReason, at: q.lostAt }));
  return {
    all: lossCounts(rows),
    recent: lossCounts(rows, since),
    latest: lost.slice(0, 12).map((q) => ({
      id: q.id,
      number: q.number,
      title: q.title,
      owner: q.owner?.name ?? "",
      reason: lossLabel(q.lostReason),
      note: q.lostNote,
      at: q.lostAt,
    })),
  };
}

/** Fiche d'une architecte : parcours daté, visites, pages, incidents. */
export async function activityDetail(shop: string, userId: number, now = new Date()) {
  const [user] = await architects({ id: userId });
  if (!user) return null;
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const [paths, visits, pages, incidents, logins] = await Promise.all([
    journeys(shop, [user]),
    db.proVisit.findMany({
      where: { userId },
      orderBy: { startedAt: "desc" },
      take: 40,
      include: {
        events: { where: { kind: "page" }, orderBy: { at: "asc" }, select: { path: true } },
      },
    }),
    db.proEvent.findMany({
      where: { userId, kind: "page", at: { gte: since } },
      select: { path: true },
    }),
    db.proEvent.findMany({
      where: { userId, kind: { in: ["error", "login_failed"] } },
      orderBy: { at: "desc" },
      take: 20,
      select: { kind: true, path: true, detail: true, at: true },
    }),
    db.proEvent.count({ where: { userId, kind: "login", at: { gte: since } } }),
  ]);
  const p = paths.get(userId)!;
  const recent = visits.filter((v) => v.lastSeenAt >= since);
  const time = recent.reduce((n, v) => n + visitMs(v), 0);
  const lastSeen = visits[0]?.lastSeenAt ?? user.lastLoginAt;
  const errors = incidents.filter((i) => i.kind === "error" && i.at >= since).length;
  const failed = incidents.filter((i) => i.kind === "login_failed" && i.at >= since).length;
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      firm: user.firm?.name || user.office?.firm?.name || "",
      active: user.active,
    },
    lastSeen,
    logins,
    // Même compte que la page Activité (relecture 7, défaut 5).
    visits30: visitDates(recent, [user.lastLoginAt], now).filter((d) => d >= since).length,
    time,
    average: recent.length ? time / recent.length : 0,
    quotes: p.quotes,
    steps: journeySteps(p.journey),
    reached: reached(p.journey),
    halt: halt(p.journey, now),
    signals: signals({
      journey: p.journey,
      lastSeen,
      errors,
      failedLogins: failed,
      emptyQuotes: p.emptyQuotes,
      now,
    }),
    topPages: topPages(pages.map((e) => e.path)),
    visits: visits.map((v) => ({
      id: v.id,
      startedAt: v.startedAt,
      ms: visitMs(v),
      device: v.device,
      pages: v.pages,
      trail: trail(v.events.map((e) => e.path)),
      exit: v.exitPath,
    })),
    incidents,
  };
}
