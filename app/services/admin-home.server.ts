import db from "../db.server";
import { readBilling } from "./decision.server";
import { visitMs } from "../domain/activity";
import {
  levelByWeek,
  monthStart,
  sumByWeek,
  trendStart,
} from "../domain/trend";
import type { Dashboard } from "./dashboard.server";
import type { SupplierBlock } from "../domain/supplier-orders";
import type { OpenIssue } from "../components/dashboard/OpenIssues";

// Accueil de l'équipe (audit du 14/12/2026, constat 3) : quatre chiffres avec
// leur courbe sur 12 semaines, puis une seule file d'actions triée par
// urgence. Lecture seule.

export type Kpi = {
  value: number;
  trend: number[];
  /** Valeur de la période de comparaison (relecture du 15/12/2026, défaut 32). */
  previous: number;
  /** Comparaison : même période du mois précédent, ou niveau d'il y a 4 semaines (ISO). */
  compare: { kind: "month" | "date"; at: string };
};

/** Niveau d'il y a quatre semaines : avant-avant-dernier point de la courbe. */
const BACK = 4;
const levelKpi = (value: number, trend: number[], now: Date): Kpi => ({
  value,
  trend,
  previous: trend[trend.length - 1 - BACK] ?? 0,
  compare: { kind: "date", at: new Date(now.getTime() - BACK * 7 * 86_400_000).toISOString() },
});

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
): Promise<AdminKpis> {
  const since = trendStart(now);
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
  const month = monthStart(now);
  // Même période du mois précédent : du 1er au même jour.
  const prevMonth = monthStart(new Date(month.getTime() - 86_400_000));
  const prevUntil = new Date(prevMonth.getTime() + (now.getTime() - month.getTime()));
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
  const unansweredTrend = levelByWeek(
    sent.map((q) => ({
      from: q.revisions[0]?.sentAt ?? null,
      to:
        q.decisions[0]?.acceptedAt ??
        q.lostAt ??
        (q.status === "deleted" || q.status === "archived" ? q.updatedAt : null),
    })),
    now,
  );
  // Le chiffre du jour est celui de la liste des devis « Envoyés ».
  unansweredTrend[unansweredTrend.length - 1] = sentNow;
  return {
    invoiced: {
      value: invoiced
        .filter((d) => d.invoicedAt! >= month)
        .reduce((n, d) => n + amount(d), 0),
      trend: sumByWeek(
        invoiced.map((d) => ({ at: d.invoicedAt, value: amount(d) })),
        now,
      ),
      previous: invoiced
        .filter((d) => d.invoicedAt! >= prevMonth && d.invoicedAt! < prevUntil)
        .reduce((n, d) => n + amount(d), 0),
      compare: { kind: "month", at: prevMonth.toISOString() },
    },
    toInvoice: levelKpi(
      decisions
        .filter((d) => d.status === "signed")
        .reduce((n, d) => n + amount(d), 0),
      levelByWeek(
        decisions.map((d) => ({
          from: signedOpen(d),
          to: d.invoicedAt ?? d.cancelledAt ?? d.reopenedAt ?? (d.status === "signed" ? null : signedOpen(d)),
          value: amount(d),
        })),
        now,
      ),
      now,
    ),
    lateSignatures: levelKpi(
      late.filter((d) => d.status === "accepted" && d.deadline < now).length,
      levelByWeek(
        late.map((d) => ({ from: d.deadline, to: closedSigning(d) })),
        now,
      ),
      now,
    ),
    unanswered: levelKpi(sentNow, unansweredTrend, now),
  };
}

const short = (d: Date | string) =>
  new Date(d).toLocaleDateString("fr-BE", {
    day: "numeric",
    month: "short",
    timeZone: "Europe/Brussels",
  });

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
        detail: short(d.deadline),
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
        detail: `${q.progress!.ordered}/${q.progress!.total}`,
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
      detail: short(i.createdAt),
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
      detail: short(r.createdAt),
      at: r.createdAt.toISOString(),
    });
  for (const s of samples)
    out.push({
      key: `samples-${s.id}`,
      kind: "samples",
      href: "/app/echantillons",
      title: `${s.user.name} · ${s._count.items} finition${s._count.items > 1 ? "s" : ""}`,
      group: "Échantillons",
      detail: short(s.createdAt),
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
  const since = trendStart(now);
  const users = await db.user.findMany({
    where: { role: { not: "admin" }, active: true },
    select: { id: true },
  });
  const ids = users.map((u) => u.id);
  const [visits, quotes] = await Promise.all([
    db.proVisit.findMany({
      where: { userId: { in: ids }, startedAt: { gte: since } },
      select: { userId: true, startedAt: true, lastSeenAt: true },
    }),
    db.quote.findMany({
      where: { shop, ownerId: { in: ids }, createdAt: { gte: since } },
      select: { createdAt: true },
    }),
  ]);
  const seenWeeks = sumByWeek(visits.map((v) => ({ at: v.startedAt })), now);
  // Architectes venues : une par semaine, quel que soit le nombre de visites.
  const firstByWeek = new Map<string, Date>();
  for (const v of visits) {
    const k = `${v.userId}-${Math.floor((now.getTime() - v.startedAt.getTime()) / (7 * 86_400_000))}`;
    if (!firstByWeek.has(k)) firstByWeek.set(k, v.startedAt);
  }
  return {
    seen: sumByWeek([...firstByWeek.values()].map((at) => ({ at })), now),
    visits: seenWeeks,
    time: sumByWeek(visits.map((v) => ({ at: v.startedAt, value: visitMs(v) })), now),
    quotes: sumByWeek(quotes.map((q) => ({ at: q.createdAt })), now),
  };
}
