import type { Prisma } from "@prisma/client";
import { ownerWhere, type OwnerScope } from "./context.server";
import db from "../db.server";
import {
  accessLines,
  quoteSchema,
  type Line,
  type QuoteState,
} from "../domain/quote";
import { applyChoices, readChoices } from "../domain/proposal";
import {
  goods,
  linesByBrand,
  projectProgress,
  withReceived,
  type BrandOrderView,
} from "../domain/orders";
import { gql, type Admin } from "./shopify-api.server";
import { audit } from "./audit-log.server";
import { deliver, enqueueMail, registerMail } from "./outbox.server";
import { quoteRecipient } from "./recipient.server";
import { appUrl, mikadoAlertEmail } from "./mail.server";
import { formatLongDate, translator } from "../i18n/core";
import { renderMail } from "./mail-layout.server";
import { UserRefusal } from "../domain/refusal";

// Commandes par marque (Cyril, 02/12/2026) : un projet entre dans la liste
// quand l'architecte a contresigné l'acceptation du client, ou quand Mikado
// Deco a créé la commande Shopify. Les lignes viennent de la version acceptée,
// avec les choix du client.

/**
 * Constat 76 : les projets non livrés sont tous chargés, quel que soit leur
 * âge ; seuls les projets livrés sont limités aux plus récents, et leur total
 * est compté à part.
 */
export const DELIVERED_SHOWN = 100;

const vendorQuery = `query Vendors($ids: [ID!]!) { nodes(ids: $ids) { ... on ProductVariant { id product { vendor } } } }`;
export const ordersOperations = { vendorQuery };

export type ProjectOrders = {
  quoteId: number;
  number: string | null;
  title: string;
  customer: string;
  owner: string | null;
  /** Contresignature ou commande Shopify : début de la commande. */
  since: string | null;
  deliveredAt: string | null;
  /** Constat 37 : accès au lieu de livraison, lu dans la version acceptée. */
  access: string[];
  brands: BrandOrderView[];
  progress: ReturnType<typeof projectProgress>;
};

/** Marques des lignes enregistrées avant que le devis ne garde la marque. */
async function vendors(admin: Admin | null, ids: string[]) {
  const map = new Map<string, string>();
  if (!admin || !ids.length) return map;
  for (let i = 0; i < ids.length; i += 100) {
    const data = await gql<{
      nodes: ({ id: string; product: { vendor: string } | null } | null)[];
    }>(admin, vendorQuery, { ids: ids.slice(i, i + 100) });
    for (const n of data.nodes)
      if (n?.id && n.product?.vendor) map.set(n.id, n.product.vendor);
  }
  return map;
}

function parse(raw: string): QuoteState | null {
  try {
    return quoteSchema.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function loadOrders(
  shop: string,
  admin: Admin | null,
  /** `delivered` : projets livrés lus, les plus récents (« Voir plus »). */
  scope: { owner?: OwnerScope; quoteId?: number; delivered?: number } = {},
) {
  return build(
    admin,
    {
      shop,
      ...ownerWhere(scope.owner ?? null),
      ...(scope.quoteId ? { id: scope.quoteId } : {}),
    },
    scope.delivered ?? DELIVERED_SHOWN,
  );
}

async function build(
  admin: Admin | null,
  where: { shop?: string; ownerId?: number | { in: number[] }; id?: number },
  shown: number,
) {
  const scope = {
    ...where,
    status: { notIn: ["archived", "deleted"] },
    OR: [
      { status: "converted" },
      { decisions: { some: { status: { in: ["signed", "invoiced"] } } } },
    ],
  };
  const [open, delivered, deliveredTotal] = await Promise.all([
    query({ ...scope, deliveredAt: null }),
    query({ ...scope, deliveredAt: { not: null } }, shown),
    db.quote.count({ where: { ...scope, deliveredAt: { not: null } } }),
  ]);
  const rows = [...open, ...delivered];
  return finish(admin, rows, deliveredTotal, shown);
}

function query(where: Prisma.QuoteWhereInput, take?: number) {
  return db.quote.findMany({
    where,
    orderBy: take
      ? [{ deliveredAt: "desc" }, { id: "desc" }]
      : [{ updatedAt: "desc" }, { id: "desc" }],
    ...(take ? { take } : {}),
    include: {
      owner: { select: { name: true } },
      conversion: { select: { acceptedAt: true, updatedAt: true } },
      brandOrders: true,
      decisions: {
        where: { status: { in: ["signed", "invoiced"] } },
        orderBy: { acceptedAt: "desc" },
        take: 1,
        select: {
          choices: true,
          architectSignedAt: true,
          revision: { select: { state: true } },
        },
      },
    },
  });
}

async function finish(
  admin: Admin | null,
  rows: Awaited<ReturnType<typeof query>>,
  deliveredTotal: number,
  shown: number,
) {
  const parsed = rows.flatMap((q) => {
    const d = q.decisions[0];
    const base = parse(d ? d.revision.state : q.state);
    if (!base) return [];
    const state = d ? applyChoices(base, readChoices(d.choices)) : base;
    return [{ q, d, lines: goods(state), access: accessLines(state.access) }];
  });
  let shopifyError = false;
  let map = new Map<string, string>();
  try {
    map = await vendors(admin, [
      ...new Set(
        parsed.flatMap((p) =>
          p.lines
            .filter((l) => !l.vendor && l.variantId)
            .map((l) => l.variantId!),
        ),
      ),
    ]);
  } catch {
    shopifyError = true;
  }
  const vendorOf = (l: Line) =>
    l.vendor || (l.variantId ? map.get(l.variantId) : undefined);
  const projects = parsed.map(({ q, d, lines, access }): ProjectOrders => {
    const grouped = linesByBrand(lines, vendorOf);
    const saved = new Map(q.brandOrders.map((b) => [b.vendor, b]));
    // Une marque cochée puis retirée du devis reste visible : la commande existe.
    const names = [
      ...grouped.keys(),
      ...[...saved.keys()].filter((v) => !grouped.has(v)),
    ];
    const brands = names.map((vendor) => {
      const b = saved.get(vendor);
      return {
        vendor,
        lines: withReceived(grouped.get(vendor) ?? [], b?.received ?? "{}"),
        orderedAt: b?.orderedAt?.toISOString() ?? null,
        reference: b?.reference ?? "",
        arrivedAt: b?.arrivedAt?.toISOString() ?? null,
        expectedAt: b?.expectedAt?.toISOString() ?? null,
        revisedAt: b?.revisedAt?.toISOString() ?? null,
        delayCause: b?.delayCause ?? "",
      };
    });
    const since =
      d?.architectSignedAt ??
      q.conversion?.acceptedAt ??
      q.conversion?.updatedAt ??
      null;
    return {
      quoteId: q.id,
      number: q.number,
      title: q.title,
      customer: q.customer,
      owner: q.owner?.name ?? null,
      since: since?.toISOString() ?? null,
      deliveredAt: q.deliveredAt?.toISOString() ?? null,
      access,
      brands,
      progress: projectProgress(brands, q.deliveredAt),
    };
  });
  return {
    projects,
    shopifyError,
    deliveredTotal,
    deliveredShown: Math.min(deliveredTotal, shown),
  };
}

export type BrandAction = "ordered" | "arrived";
export const isBrandAction = (v: string): v is BrandAction =>
  v === "ordered" || v === "arrived";

/**
 * Coche ou décoche une étape chez une marque. Décocher « commandé » efface
 * aussi l'arrivée ; cocher « arrivé » vaut commande passée.
 */
export async function setBrandStep(
  shop: string,
  quoteId: number,
  vendor: string,
  step: BrandAction,
  done: boolean,
  reference = "",
  now = new Date(),
) {
  const q = await db.quote.findFirst({
    where: { id: quoteId, shop },
    select: { id: true },
  });
  if (!q) return false;
  const name = vendor.trim().slice(0, 250);
  if (!name) return false;
  const ref = reference.trim().slice(0, 120);
  const current = await db.brandOrder.findUnique({
    where: { quoteId_vendor: { quoteId, vendor: name } },
  });
  const data =
    step === "ordered"
      ? done
        ? {
            orderedAt: current?.orderedAt ?? now,
            ...(ref ? { reference: ref } : {}),
          }
        : { orderedAt: null, arrivedAt: null }
      : done
        ? { arrivedAt: now, orderedAt: current?.orderedAt ?? now }
        : { arrivedAt: null };
  await db.brandOrder.upsert({
    where: { quoteId_vendor: { quoteId, vendor: name } },
    create: { quoteId, vendor: name, ...data },
    update: data,
  });
  return true;
}

export class DeliveryRefused extends UserRefusal {}

/**
 * Livré au client : coché par Mikado Deco pour tout le projet. Constat 72 :
 * le serveur relit les arrivages au moment de la validation ; si une marque
 * n'est pas entièrement arrivée, la livraison exige un motif. Chaque pose et
 * chaque retrait sont journalisés, la dérogation avec son motif.
 */
export async function setDelivered(
  shop: string,
  quoteId: number,
  done: boolean,
  now = new Date(),
  opts: { reason?: string; actor?: string | null } = {},
) {
  const q = await db.quote.findFirst({
    where: { id: quoteId, shop },
    select: { id: true },
  });
  if (!q) return false;
  const reason = (opts.reason ?? "").trim().slice(0, 300);
  if (done) {
    const { projects } = await loadOrders(shop, null, { quoteId });
    const missing = (projects[0]?.brands ?? [])
      .filter((b) => !b.arrivedAt)
      .map((b) => b.vendor);
    if (missing.length && reason.length < 5)
      throw new DeliveryRefused(
        `Pas encore arrivé chez Mikado Deco : ${missing.join(", ")}. Rechargez la page, ou indiquez le motif d'une livraison sans ces marques.`,
      );
    await db.quote.updateMany({
      where: { id: quoteId, shop, deliveredAt: null },
      data: { deliveredAt: now },
    });
    await audit({
      kind: missing.length ? "delivery.forced" : "delivery.set",
      shop,
      actor: opts.actor ?? null,
      ref: quoteId,
      detail: missing.length ? { reason, missing: missing.length } : {},
    });
    return true;
  }
  await db.quote.updateMany({
    where: { id: quoteId, shop },
    data: { deliveredAt: null },
  });
  await audit({
    kind: "delivery.unset",
    shop,
    actor: opts.actor ?? null,
    ref: quoteId,
  });
  return true;
}

/**
 * Constat 36 : quantité reçue d'une ligne. Toute la marque reçue vaut arrivée ;
 * une réception corrigée à la baisse retire l'arrivée.
 */
export async function setReceived(
  shop: string,
  quoteId: number,
  vendor: string,
  key: string,
  qty: number,
  now = new Date(),
) {
  const { projects } = await loadOrders(shop, null, { quoteId });
  const brand = projects[0]?.brands.find((b) => b.vendor === vendor);
  const line = brand?.lines.find((l) => l.key === key);
  if (!brand || !line) return false;
  const n = Math.max(0, Math.min(line.qty, Math.floor(Number(qty) || 0)));
  const received = Object.fromEntries(
    brand.lines.map((l) => [l.key, l.key === key ? n : l.received]),
  );
  const all = brand.lines.every((l) => received[l.key] >= l.qty);
  const data = {
    received: JSON.stringify(received),
    orderedAt: brand.orderedAt ? new Date(brand.orderedAt) : now,
    arrivedAt: all ? (brand.arrivedAt ? new Date(brand.arrivedAt) : now) : null,
  };
  await db.brandOrder.upsert({
    where: { quoteId_vendor: { quoteId, vendor } },
    create: { quoteId, vendor, ...data },
    update: data,
  });
  return true;
}

/**
 * Constat 36 : arrivée annoncée par la marque, puis date révisée. Une date
 * révisée plus tardive exige une cause et prévient l'architecte (file d'envoi).
 */
export async function setSchedule(
  shop: string,
  quoteId: number,
  vendor: string,
  input: { expected?: string; revised?: string; cause?: string },
) {
  const q = await db.quote.findFirst({
    where: { id: quoteId, shop },
    select: { id: true },
  });
  if (!q) return false;
  const day = (v?: string) =>
    v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00Z`) : null;
  const current = await db.brandOrder.findUnique({
    where: { quoteId_vendor: { quoteId, vendor } },
  });
  const expectedAt = day(input.expected) ?? current?.expectedAt ?? null;
  const revisedAt =
    input.revised === ""
      ? null
      : (day(input.revised) ?? current?.revisedAt ?? null);
  const cause = (input.cause ?? current?.delayCause ?? "").trim().slice(0, 200);
  const before = current?.revisedAt ?? current?.expectedAt ?? null;
  const later = !!revisedAt && !!before && revisedAt > before;
  if (later && cause.length < 3)
    throw new DeliveryRefused("Indiquez la cause du nouveau délai.");
  const data = { expectedAt, revisedAt, delayCause: revisedAt ? cause : "" };
  const keys: string[] = [];
  await db.$transaction(async (tx) => {
    const b = await tx.brandOrder.upsert({
      where: { quoteId_vendor: { quoteId, vendor } },
      create: { quoteId, vendor, ...data },
      update: data,
    });
    if (later) {
      const log = await audit(
        { kind: "order.delay", shop, ref: b.id, detail: { quoteId } },
        tx,
      );
      if (log) keys.push(await enqueueMail(tx, "delay-architect", log.id));
    }
  });
  for (const k of keys) await deliver(k);
  return true;
}

registerMail("delay-architect", async (logId) => {
  const log = await db.auditLog.findUnique({ where: { id: logId } });
  const b = log?.ref
    ? await db.brandOrder.findUnique({ where: { id: Number(log.ref) } })
    : null;
  if (!b?.revisedAt) return null;
  const q = await db.quote.findUnique({
    where: { id: b.quoteId },
    select: { id: true, number: true, title: true },
  });
  if (!q) return null;
  const to = await quoteRecipient(q.id);
  if (to.via === "mikado") return null;
  // Dans la langue de l'architecte, dates comprises (audit du 15/12/2026).
  const t = translator(to.lang);
  const d = (x: Date) => formatLongDate(to.lang, x);
  const later = !b.expectedAt || b.revisedAt > b.expectedAt;
  const title = later
    ? t("Arrivée repoussée au {date}", { date: d(b.revisedAt) })
    : t("Arrivée avancée au {date}", { date: d(b.revisedAt) });
  return {
    to: [to.email],
    // Une réponse va à Mikado Deco, qui suit la commande chez la marque.
    replyTo: mikadoAlertEmail(),
    subject: `${title} · ${q.number || t("devis n° {id}", { id: q.id })}`,
    ...renderMail({
      lang: to.lang,
      preheader: t("{vendor}, pour « {title} ».", { vendor: b.vendor, title: q.title }),
      meta: [q.number],
      title,
      lead: t("{vendor}, pour « {title} ».", { vendor: b.vendor, title: q.title }),
      blocks: [
        {
          kind: "rows",
          rows: [
            ...(b.expectedAt
              ? [
                  {
                    label: t("Prévue"),
                    value: d(b.expectedAt),
                    muted: true,
                  },
                ]
              : []),
            { label: t("Nouvelle date"), value: d(b.revisedAt), strong: true },
            ...(b.delayCause ? [{ label: t("Cause"), value: b.delayCause }] : []),
          ],
        },
        {
          kind: "button",
          label: t("Voir le suivi"),
          href: `${appUrl()}/app/quotes/${q.id}`,
        },
      ],
    }),
  };
});
