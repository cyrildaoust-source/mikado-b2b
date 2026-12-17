import { SHOWROOM_ENABLED } from "../domain/showroom";
import { requestKindLabel } from "../domain/request-options";
import { sampleNumber } from "../domain/samples";
import { visitNumber } from "../domain/visit-status";
import { INTL, translator, type Lang } from "../i18n/core";
import db from "../db.server";
import { readBilling } from "./decision.server";
import { pendingRequests } from "./requests.server";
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

export type Kpi = {
  value: number;
  trend: number[];
  previous: number;
  days: KpiPeriod;
};

type Span = { from: Date | null; to: Date | null; value?: number };

export type AdminKpis = {
  invoiced: Kpi;
  toInvoice: Kpi;
  lateSignatures: Kpi;
  unanswered: Kpi;
};

export type AdminTodoKind =
  | "check"
  | "late"
  | "invoice"
  | "order"
  | "deliver"
  | "issue"
  | "reply"
  | "access"
  | "samples"
  | "visit";

export type AdminTodo = {
  key: string;
  projectId?: number;
  number?: string | null;
  kind: AdminTodoKind;
  href: string;
  title: string;
  group: string;
  groupMeta?: string | null;
  detail?: string | null;
  at: string;
};

const RANK: Record<AdminTodoKind, number> = {
  check: 0,
  late: 1,
  issue: 2,
  reply: 3,
  invoice: 4,
  order: 5,
  deliver: 6,
  access: 7,
  samples: 8,
  visit: 9,
};

function amount(d: { billing: string | null; net: number }) {
  const billing = readBilling(d.billing);
  return billing && Number.isFinite(billing.net) ? billing.net : d.net;
}

export async function adminKpis(
  shop: string,
  sentNow: number,
  now = new Date(),
  days: KpiPeriod = DEFAULT_KPI_PERIOD,
): Promise<AdminKpis> {
  const { points, step } = KPI_PERIODS[days];
  const period = days * DAY;
  const before = new Date(now.getTime() - period);
  const since = new Date(
    Math.min(
      trendStart(now, points, step).getTime(),
      now.getTime() - 2 * period,
    ),
  );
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
  const level = (value: number, spans: Span[], last?: number): Kpi => {
    const trend = levelByWeek(spans, now, points, step);
    if (last !== undefined) trend[trend.length - 1] = last;
    return {
      value,
      trend,
      previous: levelByWeek(spans, before, 1, step)[0],
      days,
    };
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
        invoiced
          .filter((d) => d.invoicedAt! > before)
          .map((d) => ({ at: d.invoicedAt, value: amount(d) })),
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
        to:
          d.invoicedAt ??
          d.cancelledAt ??
          d.reopenedAt ??
          (d.status === "signed" ? null : signedOpen(d)),
        value: amount(d),
      })),
    ),
    lateSignatures: level(
      late.filter((d) => d.status === "accepted" && d.deadline < now).length,
      late.map((d) => ({ from: d.deadline, to: closedSigning(d) })),
    ),
    unanswered: level(sentNow, unansweredSpans, sentNow),
  };
}

export async function adminTodos(
  dashboard: Dashboard,
  issues: OpenIssue[],
  { shop, now, lang }: { shop: string; now: Date; lang: Lang },
) {
  const t = translator(lang);
  const short = (d: Date | string) =>
    new Date(d).toLocaleDateString(INTL[lang], {
      day: "numeric",
      month: "short",
      timeZone: "Europe/Brussels",
    });
  const out: AdminTodo[] = [];
  const NO_CLIENT = t("Client à choisir");
  const byQuote = new Map(dashboard.quotes.map((q) => [q.id, q]));
  for (const q of dashboard.quotes) {
    const base = {
      projectId: q.id,
      number: q.number,
      title: q.title,
      href: `/app/quotes/${q.id}`,
      group: q.customer || q.owner || NO_CLIENT,
      groupMeta: q.customer ? q.owner : null,
    };
    if (q.stage === "check")
      out.push({
        ...base,
        key: `check-${q.id}`,
        kind: "check",
        at: q.updatedAt,
      });
    const d = q.decision;
    if (d?.status === "accepted" && !d.direct && new Date(d.deadline) < now)
      out.push({
        ...base,
        key: `late-${q.id}`,
        kind: "late",
        detail: t("Échéance dépassée le {date}", { date: short(d.deadline) }),
        at: d.deadline,
      });
    if (d?.status === "signed")
      out.push({
        ...base,
        key: `invoice-${q.id}`,
        kind: "invoice",
        href: `/app/a-facturer?projet=${q.id}#projet-${q.id}`,
        at: q.updatedAt,
      });
    const progress = q.progress;
    if (progress && (progress.step === "todo" || progress.step === "partial"))
      out.push({
        ...base,
        key: `order-${q.id}`,
        kind: "order",
        href: `/app/commandes?projet=${q.id}`,
        detail: t("Commandes passées · {n}/{total}", {
          n: progress.ordered,
          total: progress.total,
        }),
        at: q.orderedAt ?? q.updatedAt,
      });
    if (progress?.step === "arrived")
      out.push({
        ...base,
        key: `deliver-${q.id}`,
        kind: "deliver",
        href: `/app/commandes?projet=${q.id}&vue=a-livrer`,
        at: q.updatedAt,
      });
  }
  for (const i of issues) {
    const q = byQuote.get(i.quoteId);
    out.push({
      key: `issue-${i.id}`,
      kind: "issue",
      href: `/app/quotes/${i.quoteId}#issues-panel-title`,
      title: [t(i.kindLabel), i.title].filter(Boolean).join(" · "),
      group: q?.customer || q?.owner || i.owner || NO_CLIENT,
      groupMeta: q?.customer ? (q.owner ?? i.owner) : null,
      detail: short(i.createdAt),
      at: i.createdAt,
    });
  }
  const pending = pendingRequests(shop);
  const limit = pending.take;
  const [messages, requests, samples, visits] = await Promise.all([
    db.mikadoRequest.findMany({
      ...pending,
      take: limit + 1,
      select: {
        id: true,
        createdAt: true,
        kind: true,
        detail: true,
        product: true,
        quoteTitle: true,
        user: { select: { name: true } },
      },
    }),
    db.referralRequest.findMany({
      where: { status: "open" },
      orderBy: { createdAt: "asc" },
      take: limit + 1,
      select: { id: true, name: true, firm: true, createdAt: true },
    }),
    db.sampleRequest.findMany({
      where: { status: "requested" },
      orderBy: { createdAt: "asc" },
      take: limit + 1,
      select: {
        id: true,
        createdAt: true,
        user: { select: { name: true } },
        _count: { select: { items: true } },
      },
    }),
    SHOWROOM_ENABLED
      ? db.showroomVisit.findMany({
          where: { status: "requested" },
          orderBy: { day: "asc" },
          take: limit + 1,
          select: {
            id: true,
            day: true,
            moment: true,
            createdAt: true,
            user: { select: { name: true } },
          },
        })
      : [],
  ]);
  for (const m of messages.slice(0, limit))
    out.push({
      key: `reply-${m.id}`,
      kind: "reply",
      href: `/app/demandes#demande-r${m.id}`,
      title: [
        t(requestKindLabel(m.kind)),
        m.product || m.detail || m.quoteTitle,
      ]
        .filter(Boolean)
        .join(" · "),
      group: m.user.name,
      detail: short(m.createdAt),
      at: m.createdAt.toISOString(),
    });
  for (const r of requests.slice(0, limit))
    out.push({
      key: `access-${r.id}`,
      kind: "access",
      href: "/app/parrainage#ref-req-title",
      title: [r.name, r.firm].filter(Boolean).join(" · "),
      group: t("Demandes d’accès"),
      detail: short(r.createdAt),
      at: r.createdAt.toISOString(),
    });
  for (const s of samples.slice(0, limit))
    out.push({
      key: `samples-${s.id}`,
      kind: "samples",
      href: `/app/echantillons#${sampleNumber(s.id)}`,
      title: s.user.name,
      group: t("Échantillons"),
      detail: [
        s._count.items > 1
          ? t("{n} finitions", { n: s._count.items })
          : t("{n} finition", { n: s._count.items }),
        short(s.createdAt),
      ].join(" · "),
      at: s.createdAt.toISOString(),
    });
  for (const v of visits.slice(0, limit))
    out.push({
      key: `visit-${v.id}`,
      kind: "visit",
      href: `/app/showroom#${visitNumber(v.id)}`,
      title: v.user.name,
      group: t("Showroom"),
      detail: `${short(v.day)} · ${v.moment === "matin" ? t("matin") : t("après-midi")}`,
      at: v.createdAt.toISOString(),
    });
  return {
    items: sortTodos(out),
    truncated: [messages, requests, samples, visits].some(
      (rows) => rows.length > limit,
    ),
  };
}

export function sortTodos(todos: AdminTodo[]) {
  return [...todos].sort(
    (a, b) => RANK[a.kind] - RANK[b.kind] || a.at.localeCompare(b.at),
  );
}

export type AdminRow = Pick<AdminTodo, "key" | "number" | "title" | "group" | "groupMeta"> & {
  actions: Pick<AdminTodo, "key" | "kind" | "href" | "detail">[];
};

// Regrouper avant la pagination. Les signalements et les demandes ont leur propre intitulé.
export function groupAdminTodos(todos: AdminTodo[]): AdminRow[] {
  const rows = new Map<string, AdminRow>();
  for (const { key, projectId, number, title, group, groupMeta, kind, href, detail } of todos) {
    const id = projectId ? `project-${projectId}` : key;
    let row = rows.get(id);
    if (!row) {
      row = { key: id, number, title, group, groupMeta, actions: [] };
      rows.set(id, row);
    }
    row.actions.push({ key, kind, href, detail });
  }
  return [...rows.values()];
}

export function toReceive(block: SupplierBlock | null) {
  if (!block || block.state !== "ok") return null;
  const orders = block.summary.open.flatMap((r) => r.orders);
  return {
    count: orders.filter((o) => o.step !== "draft" && o.step !== "received")
      .length,
    missingTransfer: block.summary.missingTransfer,
  };
}
