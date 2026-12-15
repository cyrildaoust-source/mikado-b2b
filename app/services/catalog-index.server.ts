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

// Parcours d'une marque : toutes ses fiches visibles sont lues une fois (titre,
// type, designer, étiquettes, stock), puis la recherche tolérante, les filtres
// (rayon, univers, catégorie, stock, designer) et le regroupement des versions
// se font ici. Seules les cartes de la page affichée demandent photo et prix à
// Shopify. Rien ne change dans Shopify.

export type IndexItem = {
  id: string;
  title: string;
  vendor: string;
  productType: string;
  designer: string;
  tags: string[];
  status: string;
  /** Prix public HTVA le plus bas, en centimes. */
  minPrice: number;
  /** Stock total au magasin, toutes finitions. */
  stock: number;
};

export type BrowseCard = CatalogVariantCard & {
  /** Plusieurs fiches du même modèle (une par tissu, par exemple) sous une carte. */
  group?: { model: string; count: number; versions: string[] };
};

const INDEX_PAGES = 15; // 3 000 fiches par marque au plus

const quoted = (v: string) => '"' + v.replace(/[\\"]/g, "\\$&") + '"';

/** Fiches visibles d'une marque, les deux rayons, gardées dix minutes. */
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
        tags: p.sparePart ? ["piece-de-rechange"] : [],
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
              designer: metafield(namespace: "custom", key: "designer") { value } }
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
            designer: p.designer?.value || "",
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

/** Cartes complètes (photo, prix, finition présentée) des fiches d'une page. */
async function cardsFor(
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
        out.set(p.id, listedCard(c, productVariants[0]));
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
    // En stock : toutes les finitions, pour présenter celle qui est au magasin.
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

/**
 * Catalogue d'une ou plusieurs marques : recherche tolérante, catégories et
 * designers avec leur nombre de modèles, une carte par modèle. `model` montre les
 * versions d'un seul modèle (« Fauteuil Bascule Highback » : ses neuf tissus).
 */
export async function browseBrands(admin: Admin | null, filters: BrowseFilters) {
  const all = await brandIndex(admin, filters.vendors);
  // Les versions se reconnaissent sur toute la marque, les deux rayons compris.
  const titles = new Map<string, string[]>();
  for (const p of all) {
    if (!titles.has(p.vendor)) titles.set(p.vendor, []);
    titles.get(p.vendor)!.push(p.title);
  }
  const pieces = shelfOf(filters.rayon) === "pieces";
  const shelf = all
    .filter((p) => isSparePart(p) === pieces)
    .filter((p) => !filters.enStock || p.stock > 0)
    .filter((p) => !filters.univers || universeOfCategory(categoryOfProduct(p)) === filters.univers);
  const q = (filters.q || "").trim();
  const types = chosenTypes(filters);
  const designers = filters.designers || [];
  // Recherche d'abord : catégories et designers comptent les modèles qui répondent.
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
  // Catégories : selon la recherche et les designers choisis ; designers : selon
  // la recherche et les catégories.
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
    // Les versions du modèle, une carte chacune, avec leur nom de tissu.
    groups = g
      ? g.members.map((m, i) => ({ lead: m, model: m.title, members: [m], versions: [g.versions[i]] }))
      : [];
    model = g ? { title: g.model, count: g.members.length } : { title: filters.model, count: 0 };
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

/** Recherche sans marque choisie : un mot sans résultat reçoit la correction la plus proche. */
export async function globalHint(admin: Admin | null, q: string, known: string[]) {
  if (!q.trim()) return null;
  const extra = !admin
    ? demoProducts.flatMap((p) => [p.title, p.designer || ""])
    : await shopTags(admin).catch(() => [] as string[]);
  return didYouMean(q, [...known, ...extra]);
}

/** Étiquettes de la boutique (designers, modèles, matières en « isamu-noguchi »), gardées six heures. */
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
