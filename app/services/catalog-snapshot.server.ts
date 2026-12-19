import { randomUUID } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { z } from "zod";
import db from "../db.server";
import { countAmbiances } from "../domain/inspiration-photos";
import { categoryOfProduct } from "../domain/categories";
import { isSparePart } from "../domain/spare-parts";
import { demoProducts, isVisible, netPrice, visibilityQuery, type RawCard } from "./catalog.server";
import { forgetMemo, memo } from "./memo.server";
import { gql, shopInfo, ShopifyTimeout, type Admin } from "./shopify-api.server";

// Une ligne par fiche, sans photo ni liste de variantes. Les règles de
// visibilité des marques et les délais habituels sont relus à chaque visite.
const entry = z.object({
  id: z.string(),
  title: z.string(),
  vendor: z.string(),
  productType: z.string(),
  designer: z.string(),
  tags: z.array(z.string()),
  status: z.string(),
  minPrice: z.number().nullable(),
  variants: z.number(),
  leadTime: z.string().nullable(),
  stock: z.number(),
  ambiances: z.number().int().nonnegative().optional(),
});

type Entry = z.infer<typeof entry>;

const entries = z.array(entry);

const snapshot = z.object({
  fullAt: z.number(),
  since: z.number(),
  taxesIncluded: z.boolean(),
  products: z.string(),
});

type Snapshot = z.infer<typeof snapshot>;

const checkpoint = snapshot.extend({
  last: z.string().regex(/^[1-9]\d*$/),
  baseSince: z.number().nullable(),
});

function indexItem(p: Entry) {
  return { ...p, minPrice: p.minPrice ?? NaN, category: categoryOfProduct(p), sparePart: isSparePart(p) };
}

export type IndexItem = ReturnType<typeof indexItem>;

type Product = Pick<RawCard, "id" | "title" | "vendor" | "productType" | "status" |
  "totalInventory" | "leadTime" | "variantsCount"> & {
  tags: string[];
  priceRangeV2: { minVariantPrice: { amount: string } } | null;
  designer: { value: string } | null;
  mikadoDesigner: { value: string } | null;
  roles?: { jsonValue: unknown } | null;
};

const keyFor = (shop: string) => `catalogue:v1:${shop}`;
const minute = 60_000;
const day = 24 * 60 * minute;

function pack(list: Entry[]) {
  return gzipSync(JSON.stringify(list), { level: 1 }).toString("base64");
}

function unpack(value: Snapshot) {
  const json = gunzipSync(Buffer.from(value.products, "base64")).toString();

  return entries.parse(JSON.parse(json));
}

async function saved<T extends Snapshot>(key: string, schema: z.ZodType<T>) {
  const row = await db.readCache.findUnique({ where: { key } });

  if (!row) return null;

  try {
    const value = schema.parse(JSON.parse(row.value));

    return { value, products: unpack(value) };
  } catch {
    return null;
  }
}

async function readPage(admin: Admin, filter: string, last: string) {
  const data: { products: { nodes: Product[]; pageInfo: { hasNextPage: boolean } } } = await gql(
    admin,
    `query CatalogIndex($query: String!) {
      products(first: 200, query: $query, sortKey: ID) {
        nodes { id title vendor productType tags status totalInventory
          priceRangeV2 { minVariantPrice { amount } }
          variantsCount { count }
          leadTime: metafield(namespace: "custom", key: "lead_time") { value }
          designer: metafield(namespace: "custom", key: "designer") { value }
          roles: metafield(namespace: "mikado", key: "media_roles") { jsonValue }
          mikadoDesigner: metafield(namespace: "mikado", key: "designer") { value }
        }
        pageInfo { hasNextPage }
      }
    }`,
    { query: `${filter} AND id:>${last}` },
  );

  const { nodes, pageInfo } = data.products;
  if (!Array.isArray(nodes) || typeof pageInfo?.hasNextPage !== "boolean")
    throw Error("Page du catalogue incomplète.");
  const next = nodes.at(-1)?.id.split("/").pop();
  if ((nodes.length || pageInfo.hasNextPage) &&
      (!next || !/^\d+$/.test(next) || BigInt(next) <= BigInt(last)))
    throw Error("Pagination de l’index du catalogue interrompue.");
  return { nodes, next: pageInfo.hasNextPage ? next : null };
}

function applyPage(products: Map<string, Entry>, nodes: Product[], taxesIncluded: boolean) {
  for (const p of nodes) {
    if (!isVisible(p, []) || p.variantsCount?.count === 0) {
      products.delete(p.id);
      continue;
    }

    products.set(p.id, entry.parse({
      id: p.id, title: p.title, vendor: p.vendor, productType: p.productType,
      tags: p.tags, status: p.status,
      designer: p.designer?.value || p.mikadoDesigner?.value || "",
      minPrice: p.priceRangeV2 ? netPrice(p.priceRangeV2.minVariantPrice.amount, taxesIncluded) : null,
      variants: p.variantsCount?.count ?? 1,
      leadTime: p.leadTime?.value ?? null,
      stock: p.totalInventory ?? 0,
      ambiances: countAmbiances(p.roles?.jsonValue),
    }));
  }
}

// La tâche planifiée et les demandes de tri peuvent arriver sur des instances
// différentes. Aucun appel Shopify ne garde une transaction SQL ouverte.
export async function syncCatalogBatch(admin: Admin, shop: string, budgetMs: number) {
  const key = keyFor(shop);
  const draft = key + ":progress";
  const lease = { key: key + ":lock", value: randomUUID() };
  const start = Date.now();
  const deadline = start + budgetMs;
  const claim = { ...lease, at: new Date(deadline + minute) };
  const created = await db.readCache.createMany({ data: [claim], skipDuplicates: true });
  if (!created.count) {
    const taken = await db.readCache.updateMany({
      where: { key: lease.key, at: { lte: new Date(start) } }, data: claim,
    });
    if (!taken.count) return { status: "busy" as const, pages: 0, resumed: false };
  }

  try {
    const [previous, progress, { taxesIncluded }] = await Promise.all([
      saved(key, snapshot), saved(draft, checkpoint), shopInfo(admin),
    ]);
    const baseSince = previous?.value.since ?? null;
    const resume = progress && progress.value.baseSince === baseSince &&
      progress.value.taxesIncluded === taxesIncluded && Date.now() - progress.value.since < day
      ? progress : null;
    // Garder le début du relevé, y compris à la reprise : une modification
    // apportée entre deux passages sera relue à la prochaine actualisation.
    const since = resume?.value.since ?? Date.now();
    const base = previous && previous.products.every((p) => p.ambiances != null) &&
      previous.value.taxesIncluded === taxesIncluded &&
      since - previous.value.fullAt < day ? previous : null;
    const filter = base
      ? `updated_at:>='${new Date(base.value.since - 2 * minute).toISOString()}'`
      : visibilityQuery([]);
    const products = new Map((resume ?? base)?.products.map((p) => [p.id, p]));
    const meta = { fullAt: base?.value.fullAt ?? since, since, taxesIncluded };
    let last = resume?.value.last ?? "0";
    let pages = 0;
    let savedPages = 0;

    async function persist(complete: boolean) {
      const list = [...products.values()];
      if (complete) list.sort((a, b) => a.title.localeCompare(b.title, "fr") || a.id.localeCompare(b.id));
      const target = complete ? key : draft;
      const data = { ...meta, products: pack(list) };
      const value = JSON.stringify(complete ? data : { ...data, last, baseSince });
      await db.$transaction(async (tx) => {
        // Une ancienne instance ne peut jamais publier après la reprise du verrou.
        const owner = await tx.readCache.updateMany({ where: lease, data: { at: claim.at } });
        if (!owner.count) throw Error("Synchronisation du catalogue reprise par une autre instance.");
        await tx.readCache.upsert({
          where: { key: target }, create: { key: target, value }, update: { value, at: new Date() },
        });
        if (complete) await tx.readCache.deleteMany({ where: { key: draft } });
      });
      savedPages = pages;
      return list;
    }

    for (;;) {
      const page = await readPage(admin, filter, last).catch(async (error) => {
        if (pages > savedPages) await persist(false);
        throw error;
      });
      applyPage(products, page.nodes, taxesIncluded);
      pages++;
      const stats = { pages, resumed: !!resume, mode: base ? "delta" : "full", count: products.size };
      if (!page.next) {
        const list = await persist(true);
        forgetMemo(key);
        return { ...stats, status: "complete" as const, list };
      }
      last = page.next;
      if (Date.now() >= deadline) {
        await persist(false);
        return { ...stats, status: "paused" as const };
      }
      // Même une instance arrêtée brutalement laisse un point de reprise.
      if (pages - savedPages >= 15) await persist(false);
    }
  } finally {
    await db.readCache.deleteMany({ where: lease });
  }
}

export async function refreshCatalogIndex(admin: Admin, shop: string) {
  const result = await syncCatalogBatch(admin, shop, 12_000);
  if (result.status === "complete") return result.list.map(indexItem);
  const kept = await saved(keyFor(shop), snapshot);
  if (!kept) throw new ShopifyTimeout(false);

  return kept.products.map(indexItem);
}

export async function catalogIndex(admin: Admin | null, shop: string): Promise<IndexItem[]> {
  if (!admin) return demoProducts.map((p) => indexItem({
    id: p.id, title: p.title, vendor: p.vendor, productType: p.productType, status: p.status,
    designer: p.designer || "", minPrice: p.minPrice, stock: p.stock ?? 0,
    variants: p.variants, leadTime: p.leadTime,
    tags: p.sparePart ? ["piece-de-rechange", ...(p.publicTags ?? [])] : p.publicTags ?? [],
  }));
  const key = keyFor(shop);

  return memo(key, 2 * minute, async () => {
    const kept = await saved(key, snapshot);

    if (!kept) return refreshCatalogIndex(admin, shop);

    // Si la tâche planifiée a pris du retard, garder la dernière version
    // complète pendant la reprise. Ne jamais bloquer sur un import quotidien.
    if (Date.now() - kept.value.since > 30 * minute) {
      void refreshCatalogIndex(admin, shop).catch(() => console.warn("[catalogue] actualisation indisponible"));
    }

    return kept.products.map(indexItem);
  });
}
