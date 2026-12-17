import { projectImages } from "../domain/project-images";
import { readState } from "../domain/quote";
import { z } from "zod";
import db from "../db.server";
import { decodeJson, listOf, objectOf, type Json } from "../domain/json-tree";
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
  projectTimes,
  reached,
  signals,
  topPages,
  trail,
  visitMs,
  type Journey,
} from "../domain/activity";
import { isLiveDecision } from "../domain/quote-status";

export const tracked = (user: SessionUser | null) =>
  !!user && user.role !== "admin";

export type Ping = { kind: "page" | "beat" | "error"; path: string; detail?: string };

/** Signal de l'onglet : le code d'erreur peut venir en texte ou en nombre. */
const pingSchema = z.object({
  kind: z.enum(["page", "beat", "error"]),
  path: z.string(),
  detail: z.union([z.string(), z.number()]).optional().catch(undefined),
});

/** Lit le signal envoyé par l'onglet ; null s'il est mal formé. */
export function readPing(body: Json | null): Ping | null {
  const parsed = pingSchema.safeParse(body);
  if (!parsed.success) return null;
  const b = parsed.data;
  const path = cleanPath(b.path);
  if (!path) return null;
  const detail =
    b.kind === "error" && /^\d{3}$/.test(String(b.detail ?? ""))
      ? String(b.detail)
      : "";
  return { kind: b.kind, path, detail };
}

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
  if (ping.kind === "beat" && !live) return null;
  const visit = live
    ? await db.proVisit.update({
        where: { id: live.id },
        data: {
          lastSeenAt: now,
          pages: page ? { increment: 1 } : undefined,
          exitPath: page ? ping.path : undefined,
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

export async function purgeActivity(now = new Date()) {
  const before = new Date(now);
  before.setMonth(before.getMonth() - RETENTION_MONTHS);
  const [events, visits] = await db.$transaction([
    db.proEvent.deleteMany({ where: { at: { lt: before } } }),
    db.proVisit.deleteMany({ where: { lastSeenAt: { lt: before } } }),
  ]);
  return events.count + visits.count;
}

export const SECURITY_RETENTION = {
  throttleDays: 7,
  counterDays: 7,
  requestIpDays: 30,
  linkDays: 30,
};
export async function purgeSecurityTraces(now = new Date()) {
  const days = (n: number) => new Date(now.getTime() - n * 86400_000);
  const [throttles, counters, ips, accepts, resets, invites] = await db.$transaction([
    db.authThrottle.deleteMany({
      where: {
        windowStart: { lt: days(SECURITY_RETENTION.throttleDays) },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
    }),
    db.rateCounter.deleteMany({
      where: { windowStart: { lt: days(SECURITY_RETENTION.counterDays) } },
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
  return (
    throttles.count +
    counters.count +
    ips.count +
    accepts.count +
    resets.count +
    invites.count
  );
}

const min = (a: Date | null, b: Date | null | undefined) =>
  !b ? a : !a || b < a ? b : a;

function hasProducts(state: string) {
  const s = objectOf(decodeJson(state));
  const count = (k: string) => listOf(s?.[k])?.length ?? 0;
  return count("groups") + count("extras") > 0;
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

type LatestProject = { id: number; title: string; updatedAt: Date };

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
        id: true,
        title: true,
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
  const out = new Map<number, {
    journey: Journey;
    emptyQuotes: number;
    quotes: number;
    latestProject: LatestProject | null;
  }>();
  for (const u of users) {
    let opened: Date | null = null;
    for (const i of invites) if (i.userId === u.id) opened = min(opened, i.usedAt);
    opened = min(opened, accountEvents.find((e) => e.userId === u.id)?._min.at);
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
    let latestProject: LatestProject | null = null;
    let emptyQuotes = 0,
      count = 0;
    for (const q of quotes) {
      if (q.ownerId !== u.id) continue;
      if (q.status === "deleted") continue;
      if (q.status !== "archived" && (!latestProject || q.updatedAt > latestProject.updatedAt)) {
        latestProject = { id: q.id, title: q.title, updatedAt: q.updatedAt };
      }
      count++;
      j.quote = min(j.quote, q.createdAt);
      let pdf: Date | null = null;
      for (const r of q.revisions) pdf = min(pdf, r.issuedAt ?? r.createdAt);
      j.pdf = min(j.pdf, pdf);
      if (hasProducts(q.state)) j.product = min(j.product, pdf ?? q.updatedAt);
      else emptyQuotes++;
      for (const s of q.shares) {
        j.link = min(j.link, s.createdAt);
        j.viewed = min(j.viewed, s.firstViewedAt);
      }
      for (const d of q.decisions) {
        j.accepted = min(j.accepted, d.acceptedAt);
        j.signed = min(j.signed, d.architectSignedAt);
        // Une décision rouverte ou annulée n'a plus de suite.
        if (!isLiveDecision(d)) continue;
        j.invoiced = min(j.invoiced, d.invoicedAt);
        j.paid = min(j.paid, d.paidAt);
      }
      if (q.decisions.some(isLiveDecision)) {
        for (const o of q.brandOrders) j.ordered = min(j.ordered, o.orderedAt);
        j.delivered = min(j.delivered, q.deliveredAt);
      }
    }
    out.set(u.id, { journey: j, emptyQuotes, quotes: count, latestProject });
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
      house: true,
      createdAt: true,
      lastLoginAt: true,
      firm: { select: { name: true } },
      office: { select: { firm: { select: { name: true } } } },
    },
  });
}

export async function activityOverview(shop: string, now = new Date()) {
  const users = await architects();
  const ids = users.map((u) => u.id);
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const [paths, visits, lastVisits, incidents] = await Promise.all([
    journeys(shop, users),
    db.proVisit.findMany({
      where: { userId: { in: ids }, lastSeenAt: { gte: since }, startedAt: { lte: now } },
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
  ]);
  const rows = users.map((u) => {
    const mine = visits.filter((v) => v.userId === u.id);
    const time = mine.reduce((n, v) => n + visitMs(v, since, now), 0);
    const lastSeen =
      lastVisits.find((v) => v.userId === u.id)?._max.lastSeenAt ??
      u.lastLoginAt;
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
      house: u.house,
      lastSeen,
      visits: mine.length,
      time,
      quotes: p.quotes,
      latestProject: p.latestProject,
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
    },
  };
}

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
      owner: { select: { id: true, name: true } },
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
      ownerId: q.owner?.id,
      owner: q.owner?.name ?? "",
      reason: lossLabel(q.lostReason),
      note: q.lostNote,
      at: q.lostAt,
    })),
  };
}

function recentVisits(ids: number[], since: Date, now: Date) {
  return db.proVisit.findMany({
    where: { userId: { in: ids }, lastSeenAt: { gte: since }, startedAt: { lte: now } },
    select: {
      userId: true,
      startedAt: true,
      lastSeenAt: true,
      events: {
        where: { kind: { in: ["page", "error"] } },
        orderBy: [{ at: "asc" }, { id: "asc" }],
        select: { kind: true, path: true, at: true },
      },
    },
  });
}

/** Sur les projets du Studio, chaque membre garde sa propre durée. */
export async function recentProjects(shop: string, now = new Date()) {
  const quotes = await db.quote.findMany({
    where: { shop, owner: { role: "architect", active: true }, status: { notIn: ["archived", "deleted"] } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 5,
    select: { id: true, title: true, state: true, updatedAt: true, owner: { select: { id: true, name: true, house: true } } },
  });
  const team = quotes.some((q) => q.owner?.house)
    ? await db.user.findMany({
        where: { role: "architect", house: true, active: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const ids = [...new Set([...team.map((u) => u.id), ...quotes.flatMap((q) => q.owner ? [q.owner.id] : [])])];
  if (!ids.length) return [];
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const visits = await recentVisits(ids, since, now);
  const times = new Map(ids.map((id) => [id, projectTimes(visits.filter((v) => v.userId === id), since, now)]));

  return quotes.flatMap(({ owner, state, ...project }) => {
    if (!owner) return [];
    const q = { ...project, images: projectImages(readState(state)?.groups ?? []) };
    const members = owner.house ? team : [owner];
    const active = members
      .map((architect) => ({ ...q, architect, time: times.get(architect.id)?.get(q.id) ?? null }))
      .filter((row) => row.time !== null);
    return active.length ? active : [{ ...q, architect: owner, time: null }];
  });
}

/** Les compteurs sur 30 jours restent indépendants de la pagination du journal. */
export async function activityDetail(
  shop: string,
  userId: number,
  now = new Date(),
  take: { visits?: number; incidents?: number } = {},
) {
  const [user] = await architects({ id: userId });
  if (!user) return null;
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const [paths, visits, recent, last, incidents, counts, logins] = await Promise.all([
    journeys(shop, [user]),
    db.proVisit.findMany({
      where: { userId },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
      take: take.visits ?? 40,
      include: {
        events: { where: { kind: "page" }, orderBy: { at: "asc" }, select: { path: true } },
      },
    }),
    recentVisits([userId], since, now),
    db.proVisit.aggregate({ where: { userId }, _max: { lastSeenAt: true } }),
    db.proEvent.findMany({
      where: { userId, kind: { in: ["error", "login_failed"] } },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      take: take.incidents ?? 20,
      select: { kind: true, path: true, detail: true, at: true },
    }),
    db.proEvent.groupBy({
      by: ["kind"],
      where: { userId, kind: { in: ["error", "login_failed"] }, at: { gte: since } },
      _count: { _all: true },
    }),
    db.proEvent.count({ where: { userId, kind: "login", at: { gte: since } } }),
  ]);
  const p = paths.get(userId)!;
  const time = recent.reduce((n, v) => n + visitMs(v, since, now), 0);
  const lastSeen = last._max.lastSeenAt ?? user.lastLoginAt;
  const count = (kind: string) => counts.find((c) => c.kind === kind)?._count._all ?? 0;
  const errors = count("error");
  const failed = count("login_failed");
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      firm: user.firm?.name || user.office?.firm?.name || "",
      house: user.house,
      active: user.active,
    },
    lastSeen,
    logins,
    visits30: recent.length,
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
    projectTimes: projectTimes(recent, since, now),
    topPages: topPages(recent.flatMap((v) =>
      v.events.filter((e) => e.kind === "page" && e.at >= since && e.at <= now).map((e) => e.path),
    )),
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
