import db from "../db.server";
import { quoteSchema, type Line, type QuoteState } from "../domain/quote";
import { applyChoices } from "../domain/proposal";
import {
  goods,
  linesByBrand,
  projectProgress,
  type BrandOrderView,
} from "../domain/orders";
import { gql, type Admin } from "./shopify-api.server";

// Commandes par marque (Cyril, 02/12/2026) : un projet entre dans la liste
// quand l'architecte a contresigné l'acceptation du client, ou quand Mikado
// Deco a créé la commande Shopify. Les lignes viennent de la version acceptée,
// avec les choix du client.

const LIMIT = 300;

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
  scope: { owner?: number | null; quoteId?: number } = {},
) {
  return build(admin, {
    shop,
    ...(scope.owner ? { ownerId: scope.owner } : {}),
    ...(scope.quoteId ? { id: scope.quoteId } : {}),
  });
}

/** Suivi montré au client sur son lien : le devis vient du jeton vérifié. */
export async function clientTracking(quoteId: number) {
  const { projects } = await build(null, { id: quoteId });
  const p = projects[0];
  if (!p) return null;
  return {
    since: p.since,
    deliveredAt: p.deliveredAt,
    progress: p.progress,
  };
}

async function build(admin: Admin | null, where: { shop?: string; ownerId?: number; id?: number }) {
  const rows = await db.quote.findMany({
    where: {
      ...where,
      status: { notIn: ["archived", "deleted"] },
      OR: [
        { status: "converted" },
        { decisions: { some: { status: { in: ["signed", "invoiced"] } } } },
      ],
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: LIMIT,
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
  const parsed = rows.flatMap((q) => {
    const d = q.decisions[0];
    const base = parse(d ? d.revision.state : q.state);
    if (!base) return [];
    const state = d ? applyChoices(base, JSON.parse(d.choices)) : base;
    return [{ q, d, lines: goods(state) }];
  });
  let shopifyError = false;
  let map = new Map<string, string>();
  try {
    map = await vendors(admin, [
      ...new Set(
        parsed.flatMap((p) =>
          p.lines.filter((l) => !l.vendor && l.variantId).map((l) => l.variantId!),
        ),
      ),
    ]);
  } catch {
    shopifyError = true;
  }
  const vendorOf = (l: Line) =>
    l.vendor || (l.variantId ? map.get(l.variantId) : undefined);
  const projects = parsed.map(({ q, d, lines }): ProjectOrders => {
    const grouped = linesByBrand(lines, vendorOf);
    const saved = new Map(q.brandOrders.map((b) => [b.vendor, b]));
    // Une marque cochée puis retirée du devis reste visible : la commande existe.
    const names = [...grouped.keys(), ...[...saved.keys()].filter((v) => !grouped.has(v))];
    const brands = names.map((vendor) => {
      const b = saved.get(vendor);
      return {
        vendor,
        lines: grouped.get(vendor) ?? [],
        orderedAt: b?.orderedAt?.toISOString() ?? null,
        reference: b?.reference ?? "",
        arrivedAt: b?.arrivedAt?.toISOString() ?? null,
      };
    });
    const since =
      d?.architectSignedAt ?? q.conversion?.acceptedAt ?? q.conversion?.updatedAt ?? null;
    return {
      quoteId: q.id,
      number: q.number,
      title: q.title,
      customer: q.customer,
      owner: q.owner?.name ?? null,
      since: since?.toISOString() ?? null,
      deliveredAt: q.deliveredAt?.toISOString() ?? null,
      brands,
      progress: projectProgress(brands, q.deliveredAt),
    };
  });
  return { projects, shopifyError };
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
        ? { orderedAt: current?.orderedAt ?? now, ...(ref ? { reference: ref } : {}) }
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

/** Livré au client : coché par Mikado Deco pour tout le projet. */
export async function setDelivered(
  shop: string,
  quoteId: number,
  done: boolean,
  now = new Date(),
) {
  const r = await db.quote.updateMany({
    where: { id: quoteId, shop },
    data: { deliveredAt: done ? now : null },
  });
  return r.count > 0;
}
