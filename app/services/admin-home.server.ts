import { dateFiche } from "~/lib/dates";
import db from "../db.server";
import { readBilling } from "./decision.server";
import { WINDOW_DAYS, visitDates, visitMs } from "../domain/activity";
import {
  DAY,
  DEFAULT_KPI_PERIOD,
  KPI_PERIODS,
  levelByWeek,
  sumByWeek,
  trendStart,
  type KpiPeriod,
} from "../domain/trend";
import type { Dashboard } from "./dashboard.server";
import type { SupplierBlock } from "../domain/supplier-orders";
import type { OpenIssue } from "../components/dashboard/OpenIssues";

// Accueil de l'équipe (audit du 14/12/2026, constat 3) : quatre chiffres avec
// leur courbe sur 12 semaines, puis une seule file d'actions triée par
// urgence. Lecture seule.

export type Kpi = {
  value: number;
  /** Courbe de la période choisie, du plus ancien à maintenant. */
  trend: number[];
  /**
   * Valeur de la période précédente, de même durée pour les quatre chiffres
   * (relecture 2, défaut 7) : somme des N jours d'avant pour un flux, niveau
   * d'il y a N jours pour un stock.
   */
  previous: number;
  /** Durée de la période, en jours. */
  days: KpiPeriod;
};

type Span = { from: Date | null; to: Date | null; value?: number };

export type AdminKpis = {
  /** CA facturé du mois, HTVA (centimes). */
  invoiced: Kpi;
  /** Montant contresigné pas encore facturé, HTVA (centimes). */
  toInvoice: Kpi;
  /** Accords du client dont l'objectif de contresignature est passé. */
  lateSignatures: Kpi;
  /** Devis envoyés sans réponse du client. */
  unanswered: Kpi;
};

export type AdminTodoKind =
  | "check"
  | "late"
  | "invoice"
  | "order"
  | "deliver"
  | "issue"
  | "access"
  | "samples"
  | "visit";

export type AdminTodo = {
  key: string;
  kind: AdminTodoKind;
  href: string;
  title: string;
  /** Groupe de la ligne : le client du projet, ou la nature de la demande
   * (relecture du 15/12/2026, défaut 34 : le client n'est plus répété). */
  group: string;
  /** Complément du groupe : l'architecte du projet. */
  groupMeta?: string | null;
  /** Date ou avancement, en bout de ligne. */
  detail?: string | null;
  /** Date de référence (ISO), pour départager deux lignes de même urgence. */
  at: string;
};

const RANK: Record<AdminTodoKind, number> = {
  check: 0,
  late: 1,
  invoice: 2,
  order: 3,
  issue: 4,
  deliver: 5,
  access: 6,
  samples: 7,
  visit: 8,
};

const amount = (d: { billing: string | null; net: number }) =>
  readBilling(d.billing)?.net ?? d.net;

export async function adminKpis(
  shop: string,
  sentNow: number,
  now = new Date(),
  days: KpiPeriod = DEFAULT_KPI_PERIOD,
): Promise<AdminKpis> {
  const { points, step } = KPI_PERIODS[days];
  const period = days * DAY;
  const before = new Date(now.getTime() - period);
  // Assez loin pour la courbe et pour la période précédente.
  const since = new Date(Math.min(trendStart(now, points, step).getTime(), now.getTime() - 2 * period));
  const [decisions, sent] = await Promise.all([
    db.quoteDecision.findMany({
      where: {
        quote: { shop },
        OR: [
          { status: { in: ["accepted", "signed"] } },
          { acceptedAt: { gte: since } },
          { architectSignedAt: { gte: since } },
          { invoicedAt: { gte: since } },
        ],
      },
      select: {
        status: true,
        direct: true,
        net: true,
        billing: true,
        acceptedAt: true,
        deadline: true,
        architectSignedAt: true,
        invoicedAt: true,
        cancelledAt: true,
        reopenedAt: true,
      },
    }),
    // Devis envoyés : première version envoyée, première réponse du client,
    // perte ou rangement.
    db.quote.findMany({
      where: {
        shop,
        revisions: { some: { sentAt: { not: null } } },
        OR: [
          { status: { notIn: ["deleted", "archived"] } },
          { updatedAt: { gte: since } },
        ],
      },
      select: {
        status: true,
        updatedAt: true,
        lostAt: true,
        revisions: {
          where: { sentAt: { not: null } },
          orderBy: { sentAt: "asc" },
          take: 1,
          select: { sentAt: true },
        },
        decisions: {
          orderBy: { acceptedAt: "asc" },
          take: 1,
          select: { acceptedAt: true },
        },
      },
    }),
  ]);
  const invoiced = decisions.filter(
    (d) => d.status === "invoiced" && d.invoicedAt,
  );
  const signedOpen = (d: (typeof decisions)[number]) =>
    d.architectSignedAt ?? (d.direct ? d.acceptedAt : null);
  const closedSigning = (d: (typeof decisions)[number]) =>
    d.architectSignedAt ??
    d.cancelledAt ??
    d.reopenedAt ??
    (d.status === "accepted" ? null : d.deadline);
  const late = decisions.filter((d) => !d.direct);
  /** Stock : courbe de la période et niveau d'il y a N jours. */
  const level = (value: number, spans: Span[], last?: number): Kpi => {
    const trend = levelByWeek(spans, now, points, step);
    if (last !== undefined) trend[trend.length - 1] = last;
    return { value, trend, previous: levelByWeek(spans, before, 1, step)[0], days };
  };
  const sumIn = (from: Date, to: Date) =>
    invoiced
      .filter((d) => d.invoicedAt! > from && d.invoicedAt! <= to)
      .reduce((n, d) => n + amount(d), 0);
  const unansweredSpans: Span[] = sent.map((q) => ({
    from: q.revisions[0]?.sentAt ?? null,
    to:
      q.decisions[0]?.acceptedAt ??
      q.lostAt ??
      (q.status === "deleted" || q.status === "archived" ? q.updatedAt : null),
  }));
  return {
    invoiced: {
      value: sumIn(before, now),
      trend: sumByWeek(
        invoiced.map((d) => ({ at: d.invoicedAt, value: amount(d) })),
        now,
        points,
        step,
      ),
      previous: sumIn(new Date(before.getTime() - period), before),
      days,
    },
    toInvoice: level(
      decisions
        .filter((d) => d.status === "signed")
        .reduce((n, d) => n + amount(d), 0),
      decisions.map((d) => ({
        from: signedOpen(d),
        to: d.invoicedAt ?? d.cancelledAt ?? d.reopenedAt ?? (d.status === "signed" ? null : signedOpen(d)),
        value: amount(d),
      })),
    ),
    lateSignatures: level(
      late.filter((d) => d.status === "accepted" && d.deadline < now).length,
      late.map((d) => ({ from: d.deadline, to: closedSigning(d) })),
    ),
    // Le chiffre du jour est celui de la liste des devis « Envoyés ».
    unanswered: level(sentNow, unansweredSpans, sentNow),
  };
}

const short = (d: Date | string) => dateFiche(d, "fr-BE");

/**
 * File « À faire » : ce que l'équipe doit faire, une ligne par action, la
 * plus urgente en haut.
 */
export async function adminTodos(
  dashboard: Dashboard,
  issues: OpenIssue[],
  now = new Date(),
): Promise<AdminTodo[]> {
  const out: AdminTodo[] = [];
  const NO_CLIENT = "Client à choisir";
  const byQuote = new Map(dashboard.quotes.map((q) => [q.id, q]));
  for (const q of dashboard.quotes) {
    const base = {
      title: q.title,
      href: `/app/quotes/${q.id}`,
      group: q.customer || q.owner || NO_CLIENT,
      groupMeta: q.customer ? q.owner : null,
    };
    if (q.stage === "check")
      out.push({ ...base, key: `check-${q.id}`, kind: "check", at: q.updatedAt });
    const d = q.decision;
    if (d?.status === "accepted" && !d.direct && new Date(d.deadline) < now)
      out.push({
        ...base,
        key: `late-${q.id}`,
        kind: "late",
        // Colonne de droite libellée : une date dit ce qu'elle date (relecture 3, défaut 21).
        detail: `échue le ${short(d.deadline)}`,
        at: d.deadline,
      });
    if (d?.status === "signed")
      out.push({
        ...base,
        key: `invoice-${q.id}`,
        kind: "invoice",
        href: "/app/a-facturer",
        at: q.updatedAt,
      });
    const step = q.progress?.step;
    if (step === "todo" || step === "partial")
      out.push({
        ...base,
        key: `order-${q.id}`,
        kind: "order",
        href: `/app/commandes?projet=${q.id}`,
        detail: `${q.progress!.ordered}/${q.progress!.total} commandé${q.progress!.total > 1 ? "s" : ""}`,
        at: q.orderedAt ?? q.updatedAt,
      });
    if (step === "arrived")
      out.push({
        ...base,
        key: `deliver-${q.id}`,
        kind: "deliver",
        href: `/app/commandes?projet=${q.id}`,
        at: q.updatedAt,
      });
  }
  for (const i of issues) {
    const q = byQuote.get(i.quoteId);
    out.push({
      key: `issue-${i.id}`,
      kind: "issue",
      href: `/app/quotes/${i.quoteId}#issues-panel-title`,
      title: [i.kindLabel, i.title].filter(Boolean).join(" · "),
      group: q?.customer || q?.owner || i.owner || NO_CLIENT,
      groupMeta: q?.customer ? (q.owner ?? i.owner) : null,
      detail: `le ${short(i.createdAt)}`,
      at: i.createdAt,
    });
  }
  const [requests, samples, visits] = await Promise.all([
    db.referralRequest.findMany({
      where: { status: "open" },
      orderBy: { createdAt: "asc" },
      take: 50,
      select: { id: true, name: true, firm: true, createdAt: true },
    }),
    db.sampleRequest.findMany({
      where: { status: "requested" },
      orderBy: { createdAt: "asc" },
      take: 50,
      select: {
        id: true,
        createdAt: true,
        user: { select: { name: true } },
        _count: { select: { items: true } },
      },
    }),
    db.showroomVisit.findMany({
      where: { status: "requested" },
      orderBy: { day: "asc" },
      take: 50,
      select: {
        id: true,
        day: true,
        moment: true,
        createdAt: true,
        user: { select: { name: true } },
      },
    }),
  ]);
  for (const r of requests)
    out.push({
      key: `access-${r.id}`,
      kind: "access",
      href: "/app/parrainage",
      title: [r.name, r.firm].filter(Boolean).join(" · "),
      group: "Demandes d'accès",
      detail: `le ${short(r.createdAt)}`,
      at: r.createdAt.toISOString(),
    });
  for (const s of samples)
    out.push({
      key: `samples-${s.id}`,
      kind: "samples",
      href: "/app/echantillons",
      title: `${s.user.name} · ${s._count.items} finition${s._count.items > 1 ? "s" : ""}`,
      group: "Échantillons",
      detail: `le ${short(s.createdAt)}`,
      at: s.createdAt.toISOString(),
    });
  for (const v of visits)
    out.push({
      key: `visit-${v.id}`,
      kind: "visit",
      href: "/app/showroom",
      title: v.user.name,
      group: "Showroom",
      detail: `${short(v.day)} · ${v.moment === "matin" ? "matin" : "après-midi"}`,
      at: v.createdAt.toISOString(),
    });
  return sortTodos(out);
}

export function sortTodos(todos: AdminTodo[]) {
  return [...todos].sort(
    (a, b) => RANK[a.kind] - RANK[b.kind] || a.at.localeCompare(b.at),
  );
}

/** Bons commandés pas encore reçus : la ligne « N bons à recevoir ». */
export function toReceive(block: SupplierBlock | null) {
  if (!block || block.state !== "ok") return null;
  const orders = block.summary.open.flatMap((r) => r.orders);
  return {
    count: orders.filter((o) => o.step !== "draft" && o.step !== "received")
      .length,
    missingTransfer: block.summary.missingTransfer,
  };
}

/** Adresse des bons de commande dans l'admin Shopify. */
export function purchaseOrdersUrl() {
  const shop = (process.env.SHOPIFY_SHOP || "").replace(/\.myshopify\.com$/, "");
  return shop
    ? `https://admin.shopify.com/store/${shop}/purchase_orders`
    : "https://admin.shopify.com";
}

/**
 * Activité (constat 19) : architectes venues, visites, temps passé et devis
 * créés, semaine par semaine.
 */
export async function activityTrends(shop: string, now = new Date()) {
  // Courbes sur la période de la page, un point par jour (relecture 6,
  // défaut 9) ; lecture sur deux périodes pour l'écart.
  const since = new Date(now.getTime() - 2 * WINDOW_DAYS * DAY);
  const daily = (items: { at: Date | null; value?: number }[]) => sumByWeek(items, now, WINDOW_DAYS, DAY);
  const users = await db.user.findMany({
    where: { role: { not: "admin" }, active: true },
    select: { id: true, lastLoginAt: true },
  });
  const ids = users.map((u) => u.id);
  const [visits, quotes, pcon, touched] = await Promise.all([
    db.proVisit.findMany({
      where: { userId: { in: ids }, startedAt: { gte: since } },
      select: { userId: true, startedAt: true, lastSeenAt: true },
    }),
    db.quote.findMany({
      where: { shop, ownerId: { in: ids }, createdAt: { gte: since } },
      select: { createdAt: true },
    }),
    // Ouvertures de pCon par les architectes (carte « pCon et fichiers 3D »).
    db.auditLog.findMany({
      where: { kind: "models3d.pcon", shop, at: { gte: since }, actor: { in: ids.map((id) => `user:${id}`) } },
      select: { at: true },
    }),
    db.quote.findMany({
      where: { shop, ownerId: { in: ids }, updatedAt: { gte: since } },
      select: { ownerId: true, updatedAt: true },
    }),
  ]);
  // Architectes venues : une par jour, quel que soit le nombre de visites.
  // Même critère que les chiffres de la page et la page Architectes : visite,
  // connexion ou devis modifié (relecture 6, défaut 9).
  const events = [
    ...visits.map((v) => ({ user: v.userId, at: v.lastSeenAt })),
    ...users.flatMap((u) => (u.lastLoginAt && u.lastLoginAt >= since ? [{ user: u.id, at: u.lastLoginAt }] : [])),
    ...touched.map((q) => ({ user: q.ownerId!, at: q.updatedAt })),
  ];
  const firstByDay = new Map<string, Date>();
  for (const e of events) {
    const k = `${e.user}-${Math.floor((now.getTime() - e.at.getTime()) / DAY)}`;
    if (!firstByDay.has(k)) firstByDay.set(k, e.at);
  }
  // Période précédente, de même durée que les chiffres de la page (les
  // WINDOW_DAYS jours d'avant), pour l'écart de chaque carte (relecture 4,
  // défaut 11) : mêmes définitions que activityOverview.
  const end = now.getTime() - WINDOW_DAYS * DAY;
  const start = end - WINDOW_DAYS * DAY;
  const inPrevious = (d: Date) => d.getTime() >= start && d.getTime() < end;
  const before = visits.filter((v) => inPrevious(v.lastSeenAt));
  // Visites : même source que les lignes de la page Activité (relecture 7,
  // défaut 5) ; une présence sans session suivie compte pour une visite.
  const visitAt = users.flatMap((u) =>
    visitDates(
      visits.filter((v) => v.userId === u.id),
      [u.lastLoginAt, ...touched.filter((q) => q.ownerId === u.id).map((q) => q.updatedAt)],
      now,
    ).filter((d) => d >= since),
  );
  return {
    seen: daily([...firstByDay.values()].map((at) => ({ at }))),
    visits: daily(visitAt.map((at) => ({ at }))),
    time: daily(visits.map((v) => ({ at: v.lastSeenAt, value: visitMs(v) }))),
    quotes: daily(quotes.map((q) => ({ at: q.createdAt }))),
    pcon: daily(pcon.map((e) => ({ at: e.at }))),
    previous: {
      pcon: pcon.filter((e) => inPrevious(e.at)).length,
      seen: new Set(events.filter((e) => inPrevious(e.at)).map((e) => e.user)).size,
      visits: visitAt.filter(inPrevious).length,
      time: before.reduce((n, v) => n + visitMs(v), 0),
      quotes: quotes.filter((q) => inPrevious(q.createdAt)).length,
    },
  };
}
