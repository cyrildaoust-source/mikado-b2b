import { createHash } from "node:crypto";
import { ownerWhere, type OwnerScope } from "./context.server";
import { memo } from "./memo.server";
import db from "../db.server";
import {
  commercialStatus,
  quoteSchema,
  selectedLines,
  totals,
} from "../domain/quote";
import {
  needsFollowUp,
  arrivalWindow,
  daysBetween,
  deliveryLabel,
  editingAfterRelease,
  quoteLeadTime,
  stage,
  validityLeft,
  type Stage,
} from "../domain/dashboard";
import { gql, type Admin } from "./shopify-api.server";
import {
  leadLabel,
  quoteDelivery,
  productLead,
  type DeliveryEstimate,
  type ProductLead,
} from "../domain/lead-time";
import { loadLeadRules } from "./lead-times.server";
import { demoProducts } from "./catalog.server";
import { loadOrders, type ProjectOrders } from "./orders.server";
import { lastReleased, LIVE_DECISION_STATUS } from "../domain/quote-status";

// Tableau de bord : les devis du compte (tous pour Mikado Deco), classés par
// étape, avec les délais des produits et l'état des commandes Shopify.
// Lecture seule : rien n'est écrit, ni en base ni dans Shopify.

/** Au-delà, le tableau de bord ne lit que les devis les plus récents. */
const LIMIT = 300;

export type DashboardQuote = {
  id: number;
  number: string | null;
  title: string;
  customer: string;
  owner: string | null;
  stage: Stage;
  /** Statut affiché dans la liste des devis (« Brouillon », « Envoyé · R2 »…). */
  label: string;
  /** Décision en cours (constat 34) : accepté, contresigné, facturé ; commande directe. */
  decision: { status: string; direct: boolean; deadline: string } | null;
  /** Nouvelle version en cours après la dernière révision prête. */
  editing: boolean;
  total: number;
  updatedAt: string;
  sentAt: string | null;
  sentDays: number | null;
  revision: number | null;
  validity: string | null;
  validityLeft: number | null;
  orderName: string | null;
  /** Commande confirmée dans Shopify (sinon commande provisoire). */
  confirmed: boolean;
  orderedAt: string | null;
  delivery: string | null;
  lead: string | null;
  leadMissing: number;
  leadProducts: number;
  arrival: { from: string; to: string } | null;
  /** Commandes chez les marques, cochées par Mikado Deco (projet contresigné ou commandé). */
  progress: ProjectOrders["progress"] | null;
  /** Dernier retour du client sans acceptation, s'il est plus récent que la version. */
  feedbackAt: string | null;
  /** Références retenues d'un devis accepté ou commandé, pour les bons fournisseurs. */
  skus: string[];
};

export type Dashboard = {
  quotes: DashboardQuote[];
  counts: Record<Stage, number>;
  sentTotal: number;
  orderedTotal: number;
  followUps: number;
  /** Délais ou commandes non lus (Shopify indisponible). */
  shopifyError: boolean;
  truncated: boolean;
};

const leadTimeQuery = `query LeadTimes($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id product { id leadTime: metafield(namespace: "custom", key: "lead_time") { value } } } } }`;
const ordersQuery = `query DashboardOrders($ids: [ID!]!) { nodes(ids: $ids) { ... on Order { id name displayFulfillmentStatus cancelledAt processedAt } } }`;

const quoteLeadTimeQuery = `query QuoteLeadTimes($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id product { id vendor leadTime: metafield(namespace: "custom", key: "lead_time") { value } } } } }`;

export const dashboardOperations = { leadTimeQuery, ordersQuery, quoteLeadTimeQuery };

type OrderInfo = {
  id: string;
  name: string;
  displayFulfillmentStatus: string | null;
  cancelledAt: string | null;
  processedAt: string | null;
};

function chunks<T>(list: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Délais fictifs du mode local, stables d'un chargement à l'autre. */
const DEMO_LEAD = ["3-4 semaines", "7-10 jours ouvrés", "6-10 semaines", null];
function demoLead(id: string) {
  const n = [...id].reduce((a, c) => a + c.charCodeAt(0), 0);
  return DEMO_LEAD[n % DEMO_LEAD.length];
}

type LeadNode = {
  id: string;
  product: { vendor: string; leadTime: { value: string } | null } | null;
} | null;

/**
 * Marque et délai publié des variantes, lus dans Shopify. Gardés cinq minutes
 * pour la même liste de variantes : l'éditeur recharge le devis après chaque
 * enregistrement, et le délai publié par une marque ne change pas à la minute.
 * Les lots de 100 partent ensemble.
 */
function leadNodes(admin: Admin, ids: string[]): Promise<LeadNode[]> {
  const sorted = [...new Set(ids)].sort();
  if (!sorted.length) return Promise.resolve([]);
  const key = createHash("sha1").update(sorted.join(",")).digest("base64");
  return memo(`lead-nodes:${key}`, 300000, async () =>
    (
      await Promise.all(
        chunks(sorted, 100).map((part) =>
          gql<{ nodes: LeadNode[] }>(admin, quoteLeadTimeQuery, { ids: part }),
        ),
      )
    ).flatMap((d) => d.nodes),
  );
}

/**
 * Délai de chaque variante pour l'accueil : la même règle que le devis et la
 * page client (productLead : délai publié par la marque, sinon son délai
 * habituel), pour qu'un devis à « 7-10 jours ouvrés » ne devienne pas « délai
 * non renseigné » une fois commandé (audit architecte du 12/12/2026).
 */
async function leadTimes(admin: Admin | null, demo: boolean, ids: string[]) {
  const map = new Map<string, string | null>();
  if (!ids.length) return map;
  if (!admin) {
    if (demo) ids.forEach((id) => map.set(id, demoLead(id)));
    return map;
  }
  const [{ usual, sourced }, nodes] = await Promise.all([loadLeadRules(), leadNodes(admin, ids)]);
  for (const n of nodes)
    if (n?.id) {
      const v = n.product?.vendor ?? "";
      map.set(n.id, productLead(n.product?.leadTime?.value, v, usual[v], sourced)?.time.text ?? null);
    }
  return map;
}

/**
 * Délais des produits d'un devis, pour l'éditeur et la page client :
 * variante → « Délai marque : 4-5 semaines » pour une marque qui publie ses
 * délais (Cyril, 05/12/2026), sinon « Estimation : 3-5 semaines », le délai
 * habituel de la marque (Cyril, 11/12/2026). Avec la livraison estimée du
 * devis : le délai le plus long des produits retenus, compté depuis aujourd'hui.
 * Shopify indisponible : rien, le devis s'ouvre.
 * Clé : la variante Shopify, ou la référence en démonstration.
 */
export type QuoteLeads = {
  labels: Record<string, string>;
  /** Délai de chaque produit du catalogue (null : inconnu), pour recalculer la livraison estimée pendant la saisie. */
  leads: Record<string, ProductLead | null>;
  delivery: DeliveryEstimate | null;
};

export async function quoteLeadTimes(
  admin: Admin | null,
  demo: boolean,
  stateJson: string,
  today: Date = new Date(),
): Promise<QuoteLeads> {
  const none: QuoteLeads = { labels: {}, leads: {}, delivery: null };
  let state;
  try {
    state = quoteSchema.parse(JSON.parse(stateJson));
  } catch {
    return none;
  }
  const lines = [
    ...state.groups.flatMap((g) => g.items.flatMap((i) => [i, ...(i.parts ?? [])])),
    ...state.extras,
  ];
  const ids = admin
    ? lines.flatMap((l) => l.variantId || [])
    : [];
  // Délais habituels (base) et délais publiés (Shopify) : lus ensemble.
  const noNodes: LeadNode[] = [];
  const [{ usual, sourced }, nodes] = await Promise.all([
    loadLeadRules(),
    admin ? leadNodes(admin, ids).catch(() => null) : noNodes,
  ]);
  if (!nodes) return none;
  const leads = new Map<string, ProductLead | null>();
  // Démonstration : les lignes du catalogue fictif n'ont pas de variante
  // Shopify, seulement leur référence (DEMO-102-1).
  const key = (l: { variantId?: string | null; sku: string }) => l.variantId || l.sku;
  if (!admin) {
    if (!demo) return none;
    for (const l of lines) {
      const p = demoProducts.find((d) => d.productVariants.some((v) => v.sku === l.sku));
      if (!l.sku || !p) continue;
      const own = p.leadTime?.startsWith("Délai marque : ")
        ? p.leadTime.slice("Délai marque : ".length)
        : null;
      leads.set(key(l), productLead(own, p.vendor, usual[p.vendor], new Set([p.vendor])));
    }
  } else {
    for (const n of nodes) {
      if (!n?.id || !n.product) continue;
      const v = n.product.vendor;
      leads.set(n.id, productLead(n.product.leadTime?.value, v, usual[v], sourced));
    }
  }
  const labels: Record<string, string> = {};
  for (const [k, l] of leads) {
    const label = leadLabel(l);
    if (label) labels[k] = label;
  }
  const byKey = Object.fromEntries(leads);
  return { labels, leads: byKey, delivery: quoteDelivery(state, byKey, today) };
}

async function orders(admin: Admin | null, ids: string[]) {
  const map = new Map<string, OrderInfo>();
  const real = ids.filter((id) => /^gid:\/\/shopify\/Order\/\d+$/.test(id));
  if (!admin || !real.length) return map;
  for (const part of chunks(real, 100)) {
    const data = await gql<{ nodes: (OrderInfo | null)[] }>(
      admin,
      ordersQuery,
      {
        ids: part,
      },
    );
    for (const n of data.nodes) if (n?.id) map.set(n.id, n);
  }
  return map;
}

export async function loadDashboard(
  shop: string,
  owner: OwnerScope,
  admin: Admin | null,
  demo: boolean,
  now = new Date(),
): Promise<Dashboard> {
  const rows = await db.quote.findMany({
    where: {
      shop,
      status: { notIn: ["archived", "deleted"] },
      ...ownerWhere(owner),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: LIMIT + 1,
    include: {
      owner: { select: { name: true } },
      conversion: {
        select: {
          status: true,
          orderStatus: true,
          orderId: true,
          orderName: true,
          draftName: true,
          acceptedAt: true,
          updatedAt: true,
        },
      },
      feedbacks: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true, revisionId: true },
      },
      // Décision en cours : accepté, contresigné, facturé ou commande directe (constat 34).
      decisions: { where: { status: LIVE_DECISION_STATUS }, select: { direct: true, status: true, deadline: true } },
      revisions: {
        where: { publishedNumber: { not: null } },
        orderBy: { version: "desc" },
        select: {
          id: true,
          version: true,
          publishedNumber: true,
          sentAt: true,
          pdfGeneratedAt: true,
        },
      },
    },
  });
  const truncated = rows.length > LIMIT;
  const parsed = rows.slice(0, LIMIT).flatMap((q) => {
    const st = stage(q);
    if (!st) return [];
    let state;
    try {
      state = quoteSchema.parse(JSON.parse(q.state));
    } catch {
      return [];
    }
    const variants = selectedLines(state)
      .map((l) => l.variantId)
      .filter((v): v is string => !!v);
    const skus =
      st === "accepted" || st === "ordered"
        ? [...new Set(selectedLines(state).map((l) => l.sku.trim()).filter(Boolean))]
        : [];
    return [{ q, st, state, variants, skus }];
  });

  // Les délais ne servent qu'aux devis encore ouverts ou commandés.
  // Délais, commandes Shopify et suivi par marque : trois lectures
  // indépendantes, lancées ensemble. Chacune garde son propre repli.
  let shopifyError = false;
  const failed = () => {
    shopifyError = true;
    return null;
  };
  const [leadRead, ordersRead, o] = await Promise.all([
    leadTimes(admin, demo, [...new Set(parsed.flatMap((p) => p.variants))]).catch(failed),
    orders(
      admin,
      parsed.flatMap((p) =>
        p.st === "ordered" && p.q.conversion?.orderId
          ? [p.q.conversion.orderId]
          : [],
      ),
    ).catch(failed),
    loadOrders(shop, admin, { owner }).catch(failed),
  ]);
  const lead = leadRead ?? new Map<string, string | null>(),
    orderMap = ordersRead ?? new Map<string, OrderInfo>();
  const progress = new Map<number, ProjectOrders["progress"]>(
    o ? o.projects.map((p) => [p.quoteId, p.progress]) : [],
  );
  if (o?.shopifyError) shopifyError = true;

  const counts: Record<Stage, number> = {
    draft: 0,
    ready: 0,
    sent: 0,
    accepted: 0,
    ordered: 0,
    check: 0,
  };
  let sentTotal = 0,
    orderedTotal = 0,
    followUps = 0;
  const quotes = parsed.map(({ q, st, state, variants, skus }): DashboardQuote => {
    counts[st]++;
    const total = totals(state).total;
    const released = lastReleased(q.revisions);
    const sentAt =
      st === "sent" && released?.sentAt ? new Date(released.sentAt) : null;
    const sentDays = sentAt ? daysBetween(sentAt, now) : null;
    if (st === "sent") {
      sentTotal += total;
      if (needsFollowUp(st, sentAt, now)) followUps++;
    }
    const c = q.conversion;
    const order = c?.orderId ? orderMap.get(c.orderId) : undefined;
    const confirmed = st === "ordered" && c?.orderStatus === "complete";
    // L'arrivée se compte depuis la commande confirmée, pas depuis le brouillon.
    const orderedAt = confirmed
      ? new Date(
          order?.processedAt || c?.acceptedAt || c?.updatedAt || q.updatedAt,
        )
      : null;
    if (st === "ordered" || st === "accepted") orderedTotal += total;
    const lt =
      shopifyError && !lead.size ? null : quoteLeadTime(variants, lead);
    const win = orderedAt && lt ? arrivalWindow(orderedAt, lt.longest) : null;
    return {
      id: q.id,
      number: q.number,
      title: q.title,
      customer: q.customer,
      owner: q.owner?.name || null,
      stage: st,
      label: commercialStatus(q),
      decision: q.decisions[0]
        ? {
            status: q.decisions[0].status,
            direct: q.decisions[0].direct,
            deadline: q.decisions[0].deadline.toISOString(),
          }
        : null,
      editing: editingAfterRelease(q),
      total,
      updatedAt: q.updatedAt.toISOString(),
      sentAt: sentAt?.toISOString() || null,
      sentDays,
      revision: released?.publishedNumber ?? null,
      validity: state.validity || null,
      validityLeft: validityLeft(state.validity, now),
      orderName: order?.name || c?.orderName || c?.draftName || null,
      confirmed,
      orderedAt: orderedAt?.toISOString() || null,
      delivery: order
        ? deliveryLabel(order.displayFulfillmentStatus, !!order.cancelledAt)
        : null,
      lead: lt?.longest?.text ?? null,
      leadMissing: lt?.missing ?? 0,
      leadProducts: lt?.products ?? 0,
      arrival: win
        ? { from: win.from.toISOString(), to: win.to.toISOString() }
        : null,
      progress: progress.get(q.id) ?? null,
      // Retour sur la dernière révision publiée : l'architecte n'a pas encore
      // envoyé de nouvelle version.
      feedbackAt:
        q.feedbacks[0] && q.feedbacks[0].revisionId === q.revisions[0]?.id
          ? q.feedbacks[0].createdAt.toISOString()
          : null,
      skus,
    };
  });
  return {
    quotes,
    counts,
    sentTotal,
    orderedTotal,
    followUps,
    shopifyError,
    truncated,
  };
}
