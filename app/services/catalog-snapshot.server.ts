import { gzipSync, gunzipSync } from "node:zlib";
import { z } from "zod";
import db from "../db.server";
import { countAmbiances } from "../domain/inspiration-photos";
import { categoryOfProduct } from "../domain/categories";
import { isSparePart } from "../domain/spare-parts";
import { demoProducts, isVisible, netPrice, visibilityQuery, type RawCard } from "./catalog.server";
import { forgetMemo, memo } from "./memo.server";
import { recache } from "./read-cache.server";
import { gql, shopInfo, type Admin } from "./shopify-api.server";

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

function unpack(value: Snapshot) {
  const json = gunzipSync(Buffer.from(value.products, "base64")).toString();

  return entries.parse(JSON.parse(json));
}

async function saved(key: string) {
  const row = await db.readCache.findUnique({ where: { key } });

  if (!row) return null;

  try {
    const value = snapshot.parse(JSON.parse(row.value));

    return { value, products: unpack(value) };
  } catch {
    return null;
  }
}

// Parcours par identifiant croissant, sans plafond de pages. Un changement
// de statut retire aussi la fiche. Une relecture quotidienne purge les
// suppressions et rattrape d'éventuelles mises à jour tardives.
async function syncProducts(admin: Admin, previous: Awaited<ReturnType<typeof saved>>) {
  const since = Date.now();
  const { taxesIncluded } = await shopInfo(admin);

  // Un ancien index reste lisible le temps de son premier renouvellement complet.
  const base = previous && previous.products.every((p) => p.ambiances != null) &&
    previous.value.taxesIncluded === taxesIncluded &&
    since - previous.value.fullAt < 24 * 60 * minute ? previous : null;

  const products = new Map(base?.products.map((p) => [p.id, p]));

  const filter = base
    ? `updated_at:>='${new Date(base.value.since - 2 * minute).toISOString()}'`
    : visibilityQuery([]);

  let last = "0";

  for (;;) {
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

    for (const p of data.products.nodes) {
      if (!isVisible(p, []) || p.variantsCount?.count === 0) {
        products.delete(p.id);
        continue;
      }

      products.set(p.id, {
        id: p.id, title: p.title, vendor: p.vendor, productType: p.productType,
        tags: p.tags, status: p.status,
        designer: p.designer?.value || p.mikadoDesigner?.value || "",
        minPrice: p.priceRangeV2 ? netPrice(p.priceRangeV2.minVariantPrice.amount, taxesIncluded) : null,
        variants: p.variantsCount?.count ?? 1,
        leadTime: p.leadTime?.value ?? null,
        stock: p.totalInventory ?? 0,
        ambiances: countAmbiances(p.roles?.jsonValue),
      });
    }

    if (!data.products.pageInfo.hasNextPage) break;
    const id = data.products.nodes.at(-1)?.id.split("/").pop();

    if (!id || !/^\d+$/.test(id) || BigInt(id) <= BigInt(last))
      throw Error("Pagination de l’index du catalogue interrompue.");
    last = id;
  }

  const list = [...products.values()].sort((a, b) => a.title.localeCompare(b.title, "fr") || a.id.localeCompare(b.id));

  return {
    fullAt: base?.value.fullAt ?? since, since, taxesIncluded,
    products: gzipSync(JSON.stringify(list), { level: 1 }).toString("base64"),
  };
}

// Une seule écriture après la dernière page. Les autres instances gardent
// l'index complet précédent pendant la synchronisation.
export async function refreshCatalogIndex(admin: Admin, shop: string) {
  const key = keyFor(shop);
  const value = await recache(key, async () => syncProducts(admin, await saved(key)), { requireWrite: true });
  forgetMemo(key);

  return unpack(value).map(indexItem);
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
    const kept = await saved(key);

    if (!kept) {
      const value = await recache(key, () => syncProducts(admin, null), { requireWrite: true });

      return unpack(value).map(indexItem);
    }

    // Si la tâche planifiée a pris du retard, garder la dernière version
    // complète pendant la reprise. Ne jamais bloquer sur un import quotidien.
    if (Date.now() - kept.value.since > 30 * minute) {
      void refreshCatalogIndex(admin, shop).catch(() => console.warn("[catalogue] actualisation indisponible"));
    }

    return kept.products.map(indexItem);
  });
}
