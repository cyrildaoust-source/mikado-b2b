import { memo } from "./memo.server";
import { gql, shopInfo, type Admin } from "./shopify-api.server";
import { sourcedBrands } from "./lead-times.server";
import {
  brandRules,
  card,
  cardFields,
  chosenTypes,
  CATALOG_PAGE,
  demoProducts,
  demoThumbnail,
  isVisible,
  listedCard,
  netPrice,
  stockedFirst,
  visibilityQuery,
  type CatalogFilters,
  type CatalogVariantCard,
  type RawListed,
} from "./catalog.server";
import { CATEGORY_NAMES, categoryOfProduct, universeOfCategory } from "../domain/categories";
import { isSparePart, shelfOf } from "../domain/spare-parts";
import { didYouMean, groupVersions, search } from "../domain/catalog-search";

export type IndexItem = {
  id: string;
  title: string;
  vendor: string;
  productType: string;
  designer: string;
  tags: string[];
  status: string;
  minPrice: number;
  stock: number;
};

export type BrowseCard = CatalogVariantCard & {
  group?: { model: string; count: number; versions: string[] };
};

const INDEX_PAGES = 15;

const quoted = (v: string) => '"' + v.replace(/[\\"]/g, "\\$&") + '"';

async function vendorIndex(admin: Admin | null, vendor: string): Promise<IndexItem[]> {
  const rules = await brandRules();
  if (!admin)
    return demoProducts
      .filter((p) => p.vendor === vendor && isVisible(p, rules))
      .map((p) => ({
        id: p.id,
        title: p.title,
        vendor: p.vendor,
        productType: p.productType,
        designer: p.designer || "",
        tags: p.sparePart ? ["piece-de-rechange", ...(p.publicTags ?? [])] : p.publicTags ?? [],
        status: p.status,
        minPrice: p.minPrice,
        stock: p.stock ?? 0,
      }));
  const query = `${visibilityQuery(rules)} AND vendor:${quoted(vendor)}`;
  return memo(`index:${query}`, 600000, async () => {
    const info = await shopInfo(admin);
    const out: IndexItem[] = [];
    let after: string | null = null;
    for (let page = 0; page < INDEX_PAGES; page++) {
      const data: {
        products: {
          nodes: (Omit<IndexItem, "designer" | "minPrice" | "stock"> & {
            designer: { value: string } | null;
            mikadoDesigner: { value: string } | null;
            totalInventory: number | null;
            priceRangeV2: { minVariantPrice: { amount: string } } | null;
          })[];
          pageInfo: { hasNextPage: boolean; endCursor: string };
        };
      } = await gql(
        admin,
        `query BrandIndex($query: String!, $after: String) {
          products(first: 200, after: $after, query: $query, sortKey: TITLE) {
            nodes { id title vendor productType tags status totalInventory
              priceRangeV2 { minVariantPrice { amount } }
              designer: metafield(namespace: "custom", key: "designer") { value }
              mikadoDesigner: metafield(namespace: "mikado", key: "designer") { value } }
            pageInfo { hasNextPage endCursor }
          }
        }`,
        { query, after },
      );
      for (const p of data.products.nodes)
        if (isVisible(p, rules))
          out.push({
            id: p.id,
            title: p.title,
            vendor: p.vendor,
            productType: p.productType,
            tags: p.tags,
            status: p.status,
            designer: p.designer?.value || p.mikadoDesigner?.value || "",
            minPrice: p.priceRangeV2
              ? netPrice(p.priceRangeV2.minVariantPrice.amount, info.taxesIncluded)
              : NaN,
            stock: p.totalInventory ?? 0,
          });
      if (!data.products.pageInfo.hasNextPage) break;
      after = data.products.pageInfo.endCursor;
    }
    return out;
  });
}

export async function brandIndex(admin: Admin | null, vendors: string[]) {
  const lists = await Promise.all(vendors.map((v) => vendorIndex(admin, v)));
  return lists.flat();
}

const counted = (values: string[]) => {
  const m = new Map<string, number>();
  values.filter(Boolean).forEach((v) => m.set(v, (m.get(v) || 0) + 1));
  return [...m]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "fr"));
};

export async function cardsFor(
  admin: Admin | null,
  ids: string[],
  enStock: boolean,
): Promise<Map<string, CatalogVariantCard>> {
  const out = new Map<string, CatalogVariantCard>();
  if (!ids.length) return out;
  if (!admin) {
    for (const p of demoProducts)
      if (ids.includes(p.id)) {
        const {
          description: _d,
          images: _i,
          options: _o,
          specs: _s,
          models3d: _m,
          priceCategories: _pc,
          productVariants,
          ...c
        } = p;
        out.set(p.id, listedCard({ ...c, image: demoThumbnail(c.image) }, productVariants[0]));
      }
    return out;
  }
  const [info, sourced] = await Promise.all([shopInfo(admin), sourcedBrands()]);
  const data = await gql<{ nodes: (RawListed | null)[] }>(
    admin,
    `query Cards($ids: [ID!]!, $variants: Int!) {
      nodes(ids: $ids) { ... on Product { ${cardFields}
        variants(first: $variants) { nodes { id title sku inventoryQuantity } } } }
    }`,
    { ids, variants: enStock ? 100 : 1 },
  );
  for (const p of data.nodes) {
    if (!p?.variants?.nodes.length) continue;
    const nodes = enStock ? stockedFirst(p.variants.nodes) : p.variants.nodes;
    const stocked = enStock ? nodes.filter((v) => (v.inventoryQuantity ?? 0) > 0).length : 0;
    out.set(p.id, listedCard(card(p, info.taxesIncluded, sourced), nodes[0], stocked === 1));
  }
  return out;
}

export type BrowseFilters = CatalogFilters & {
  vendors: string[];
  designers?: string[];
  model?: string;
  after?: string;
};

export async function browseBrands(admin: Admin | null, filters: BrowseFilters) {
  const all = await brandIndex(admin, filters.vendors);
  const titles = new Map<string, string[]>();
  for (const p of all) {
    if (!titles.has(p.vendor)) titles.set(p.vendor, []);
    titles.get(p.vendor)!.push(p.title);
  }
  const pieces = shelfOf(filters.rayon) === "pieces";
  const shelf = all
    .filter((p) => isSparePart(p) === pieces)
    .filter((p) => !filters.tag || p.tags.includes(filters.tag))
    .filter((p) => !filters.enStock || p.stock > 0)
    .filter((p) => !filters.univers || universeOfCategory(categoryOfProduct(p)) === filters.univers);
  const q = (filters.q || "").trim();
  const types = chosenTypes(filters);
  const designers = filters.designers || [];
  const found = q ? search(shelf, q) : shelf;
  const hint =
    q && !found.length
      ? didYouMean(q, [
          ...new Set(shelf.flatMap((p) => [p.title, p.productType, p.designer, p.vendor])),
        ])
      : null;
  const inType = (p: IndexItem) =>
    !types.length || types.includes(categoryOfProduct(p)) || types.includes(p.productType);
  const byDesigner = (p: IndexItem) => !designers.length || designers.includes(p.designer);
  const groupsOf = (list: IndexItem[]) => groupVersions(list, titles);
  const categoryCounts = new Map<string, number>();
  for (const g of groupsOf(found.filter(byDesigner))) {
    const name = categoryOfProduct(g.lead);
    if (name) categoryCounts.set(name, (categoryCounts.get(name) || 0) + 1);
  }
  const families = CATEGORY_NAMES.filter((n) => categoryCounts.has(n)).map((n) => ({
    type: n,
    count: categoryCounts.get(n)!,
  }));
  const designerList = counted(groupsOf(found.filter(inType)).map((g) => g.lead.designer));
  let groups = groupsOf(found.filter((p) => inType(p) && byDesigner(p)));
  let model: { title: string; count: number } | null = null;
  if (filters.model) {
    const g = groups.find((x) => x.model === filters.model);
    groups = g
      ? g.members.map((m, i) => ({ lead: m, model: m.title, members: [m], versions: [g.versions[i]] }))
      : [];
    model = g ? { title: g.model, count: g.members.length } : { title: filters.model, count: 0 };
  }
  if (filters.sort?.startsWith("prix-")) {
    const price = (group: (typeof groups)[number]) => Math.min(...group.members.map((p) => p.minPrice));
    groups.sort((a, b) => (price(a) - price(b)) * (filters.sort === "prix-desc" ? -1 : 1));
  }
  const start = Math.max(Number(filters.after) || 0, 0);
  const end = start + CATALOG_PAGE;
  const page = groups.slice(start, end);
  const cards = await cardsFor(
    admin,
    page.map((g) => g.lead.id),
    !!filters.enStock,
  );
  const items: BrowseCard[] = page.flatMap((g) => {
    const c = cards.get(g.lead.id);
    if (!c) return [];
    return [
      g.members.length > 1
        ? {
            ...c,
            title: g.model,
            minPrice: Math.min(...g.members.map((m) => m.minPrice)),
            maxPrice: Math.max(c.maxPrice, ...g.members.map((m) => m.minPrice)),
            group: { model: g.model, count: g.members.length, versions: g.versions },
          }
        : filters.model && g.versions[0]
          ? {
              ...c,
              variantTitle: c.variantTitle ? `${g.versions[0]} · ${c.variantTitle}` : g.versions[0],
            }
          : c,
    ];
  });
  return {
    items,
    next: end < groups.length ? String(end) : null,
    total: { models: groups.length, products: groups.reduce((n, g) => n + g.members.length, 0) },
    families,
    designers: designerList.map((d) => ({ name: d.value, count: d.count })),
    model,
    hint,
  };
}

export async function globalHint(admin: Admin | null, q: string, known: string[]) {
  if (!q.trim()) return null;
  const extra = !admin
    ? demoProducts.flatMap((p) => [p.title, p.designer || ""])
    : await shopTags(admin).catch((): string[] => []);
  return didYouMean(q, [...known, ...extra]);
}

function shopTags(admin: Admin) {
  return memo("shop-tags", 6 * 3600000, async () => {
    const out: string[] = [];
    let after: string | null = null;
    for (let page = 0; page < 40; page++) {
      const data: {
        productTags: { nodes: string[]; pageInfo: { hasNextPage: boolean; endCursor: string } };
      } = await gql(
        admin,
        `query Tags($after: String) { productTags(first: 250, after: $after) { nodes pageInfo { hasNextPage endCursor } } }`,
        { after },
      );
      out.push(...data.productTags.nodes.map((t) => t.replace(/-/g, " ")));
      if (!data.productTags.pageInfo.hasNextPage) break;
      after = data.productTags.pageInfo.endCursor;
    }
    return out;
  });
}
