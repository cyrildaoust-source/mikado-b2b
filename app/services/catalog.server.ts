import { sampleGroup } from "../domain/sample-finishes";
import { literalFold } from "../domain/search-fold";
import { rankBySearch } from "../domain/search-rank";
import { createHash } from "node:crypto";
import { tagLabel } from "../domain/relations";
import { demoIllustration } from "./demo-illustration";
import { DEMO_REEL } from "./demo-catalogue-reel";
import { dashed, cents } from "../domain/quote";
import { memo } from "./memo.server";
import { z } from "zod";
import { cached } from "./read-cache.server";
import {
  CATEGORY_NAMES,
  categoryCounts,
  categoryKeywords,
  categoryOf,
  categoryOfProduct,
  isVagueType,
  UNIVERSE_CATEGORIES,
  typesOfCategories,
  universeOfCategory,
  type Universe,
} from "../domain/categories";
import db from "../db.server";
import { compatibleParts } from "./compatible-parts.server";
import { gql, searchPrefix, shopInfo, type Admin } from "./shopify-api.server";
import { productSpecs, type RawMetafield, type SpecGroup } from "../domain/specs";
import { splitProductMedia, type ProductMedia } from "../domain/product-photos";
import { splitPriceCategories, type PriceCategories } from "../domain/price-categories";
import { productModels3d, type Models3d } from "../domain/models3d";
import { brandLibraries, type BrandRow } from "../domain/brand-page";
import { leadTimeLabel } from "../domain/lead-time";
import { sourcedBrands } from "./lead-times.server";
import { isSparePart, shelfOf, shelfQuery, type CompatiblePart, type Shelf } from "../domain/spare-parts";
import { KeyedError } from "../lib/keyed-error";
import { jeton } from "../design/jetons";

export type BrandRule = BrandRow;
export type CatalogCard = {
  id: string;
  numericId: string;
  title: string;
  vendor: string;
  productType: string;
  status: string;
  image: string;
  imageAlt: string;
  minPrice: number;
  maxPrice: number;
  variants: number;
  mediaCount?: number;
  leadTime: string | null;
  sparePart: boolean;
  stock?: number | null;
  designer?: string;
  variantNumericId?: string;
  variantTitle?: string;
};
export type CatalogVariantCard = CatalogCard & {
  variantNumericId: string;
  variantTitle: string;
};
export type CatalogVariant = {
  id: string;
  title: string;
  sku: string;
  price: number;
  options: { name: string; value: string }[];
  image: string;
};
export type CatalogProduct = CatalogCard & {
  publicTags?: string[];
  description: string;
  specs: SpecGroup[];
  models3d: Models3d | null;
  images: { url: string; alt: string }[];
  dimensionDrawings?: { url: string; alt: string }[];
  options: { name: string; values: string[] }[];
  productVariants: CatalogVariant[];
  priceCategories: PriceCategories | null;
  hiddenVariants?: number;
  spareParts?: CompatiblePart[];
};

const quoted = (v: string) => '"' + v.replace(/[\\"]/g, "\\$&") + '"';

export function visibilityQuery(rules: BrandRule[], status = "status") {
  const hidden = rules.flatMap((r) => (r.visible ? [] : [r.vendor]));
  return `((${[`(${status}:active OR ${status}:draft)`, ...hidden.map((v) => `-vendor:${quoted(v)}`)].join(" AND ")}))`;
}

export function chosenTypes(filters: { type?: string; types?: string[] }) {
  return [
    ...new Set([...(filters.types || []), filters.type || ""].filter(Boolean)),
  ];
}

export const CATALOG_PAGE = Math.min(
  Math.max(Number(process.env.CATALOG_PAGE_SIZE) || 60, 1),
  100,
);

export type CatalogFilters = {
  vendors?: string[];
  type?: string;
  types?: string[];
  q?: string;
  tag?: string;
  ids?: string[];
  rayon?: Shelf;
  sort?: import("../domain/catalog-query").CatalogSort;
  enStock?: boolean;
  univers?: Universe;
  universeTerms?: Record<"mobilier" | "luminaires", { types: string[]; ids: string[] }>;
};

export function universeQuery(filters: CatalogFilters) {
  const terms = filters.universeTerms;
  if (!filters.univers || !terms || chosenTypes(filters).length) return "";
  const term = (types: string[], ids: string[], neg = "") => [
    ...types.map((t) => `${neg}product_type:${quoted(t)}`),
    ...ids.map((id) => `${neg}id:${id}`),
  ];
  if (filters.univers !== "objets") {
    const parts = term(terms[filters.univers].types, terms[filters.univers].ids);
    return parts.length ? `(${parts.join(" OR ")})` : "id:0";
  }
  const parts = [terms.mobilier, terms.luminaires].flatMap((t) => term(t.types, t.ids, "-"));
  return parts.length ? `(${parts.join(" AND ")})` : "";
}

export const IN_STOCK_QUERY = "inventory_total:>0";

export function catalogQuery(
  rules: BrandRule[],
  filters: CatalogFilters,
  status = "status",
) {
  const parts = [visibilityQuery(rules, status), shelfQuery(shelfOf(filters.rayon))];
  const vendors = (filters.vendors || []).filter(Boolean);
  if (vendors.length)
    parts.push(`(${vendors.map((v) => `vendor:${quoted(v)}`).join(" OR ")})`);
  const types = chosenTypes(filters);
  const ids = filters.ids || [];
  if (types.length || ids.length)
    parts.push(
      `(${[...types.map((t) => `product_type:${quoted(t)}`), ...ids.map((id) => `id:${id}`)].join(" OR ")})`,
    );

  if (filters.tag && tagLabel(filters.tag)) parts.push(`tag:${quoted(filters.tag)}`);

  if (filters.enStock) parts.push(IN_STOCK_QUERY);
  const u = universeQuery(filters);
  if (u) parts.push(u);
  if (filters.q?.trim()) parts.push(`(${searchPrefix(filters.q)})`);
  return parts.join(" AND ");
}

export function isVisible(
  p: { vendor: string; status: string },
  rules: BrandRule[],
) {
  const rule = rules.find((r) => r.vendor === p.vendor);
  if (rule && !rule.visible) return false;
  return p.status === "ACTIVE" || p.status === "DRAFT";
}

export function netPrice(amount: string, taxesIncluded: boolean) {
  return taxesIncluded ? Math.round(cents(amount) / 1.21) : cents(amount);
}

export async function brandRules() {
  return db.brandSetting.findMany({ orderBy: { vendor: "asc" }, omit: { logo: true, logoPath: true } });
}

export const cardFields = `id title vendor productType status tags
  featuredMedia { preview { image { url altText } } }
  priceRangeV2 { minVariantPrice { amount } maxVariantPrice { amount } }
  variantsCount { count }
  mediaCount { count }
  totalInventory
  leadTime: metafield(namespace: "custom", key: "lead_time") { value }`;

export type RawCard = {
  id: string;
  title: string;
  vendor: string;
  productType: string;
  status: string;
  tags?: string[];
  featuredMedia: {
    preview: { image: { url: string; altText: string | null } | null } | null;
  } | null;
  priceRangeV2: {
    minVariantPrice: { amount: string };
    maxVariantPrice: { amount: string };
  } | null;
  variantsCount: { count: number } | null;
  mediaCount?: { count: number } | null;
  totalInventory?: number | null;
  leadTime?: { value: string } | null;
};

/** `sourced` : marques dont le délai de la fiche s'affiche « Délai marque » (lead-times.server). */
export function card(p: RawCard, taxesIncluded: boolean, sourced: ReadonlySet<string>): CatalogCard {
  return {
    id: p.id,
    numericId: p.id.split("/").pop() || "",
    title: p.title,
    vendor: p.vendor,
    productType: p.productType,
    status: p.status,
    image: p.featuredMedia?.preview?.image?.url || "",
    imageAlt: p.featuredMedia?.preview?.image?.altText || p.title,
    minPrice: p.priceRangeV2 ? netPrice(p.priceRangeV2.minVariantPrice.amount, taxesIncluded) : NaN,
    maxPrice: p.priceRangeV2 ? netPrice(p.priceRangeV2.maxVariantPrice.amount, taxesIncluded) : NaN,
    variants: p.variantsCount?.count ?? 1,
    mediaCount: p.mediaCount?.count,
    leadTime: leadTimeLabel(p.leadTime?.value, p.vendor, sourced),
    sparePart: isSparePart(p),
    stock: p.totalInventory ?? null,
  };
}

const numeric = (gid: string) => gid.split("/").pop() || "";
export const finish = (title: string) =>
  title === "Default Title" ? "" : dashed(title);

export type RawListed = RawCard & {
  variants: {
    nodes: { id: string; title: string; sku?: string | null; inventoryQuantity?: number | null }[];
  };
};

export function stockedFirst<V extends { inventoryQuantity?: number | null }>(variants: V[]) {
  const i = variants.findIndex((v) => (v.inventoryQuantity ?? 0) > 0);
  return i > 0 ? [variants[i], ...variants.slice(0, i), ...variants.slice(i + 1)] : variants;
}

export type SearchedVariant<V> = { variant: V; exact: boolean };

/** Variante dont la référence est exactement celle cherchée : la carte la
 * présélectionne (audit du 07/12/2026). Sinon la première. */
export function searchedVariant<V extends { sku?: string | null }>(
  variants: V[],
  q?: string,
): SearchedVariant<V> {
  const ref = (q || "").trim().toLowerCase();
  const hit = ref
    ? variants.find((v) => (v.sku || "").trim().toLowerCase() === ref)
    : undefined;
  return { variant: hit ?? variants[0], exact: Boolean(hit) };
}

export async function listCatalog(
  admin: Admin | null,
  filters: CatalogFilters & { after?: string },
) {
  const rules = await brandRules();
  if (!admin) return demoList(filters, rules);
  const pieces = shelfOf(filters.rayon) === "pieces";
  filters = await withUniverse(admin, await withCategoryTypes(admin, filters));
  const [info, sourced] = await Promise.all([shopInfo(admin), sourcedBrands()]);
  const query = (f: typeof filters) => gql<{
    products: {
      nodes: RawListed[];
      pageInfo: { hasNextPage: boolean; endCursor: string };
    };
  }>(
    admin,
    `query Catalog($query: String!, $after: String, $sort: ProductSortKeys!, $first: Int!, $variants: Int!) {
      products(first: $first, after: $after, query: $query, sortKey: $sort) {
        nodes { ${cardFields} variants(first: $variants) { nodes { id title sku inventoryQuantity } } }
        pageInfo { hasNextPage endCursor }
      }
    }`,
    {
      query: catalogQuery(rules, f),
      after: f.after || null,
      first: CATALOG_PAGE,
      sort: f.q?.trim() ? "RELEVANCE" : "TITLE",
      variants: f.q?.trim() || f.enStock ? 100 : 1,
    },
  );
  const read = (f: typeof filters) =>
    memo(
      `list:${createHash("sha1").update(JSON.stringify([catalogQuery(rules, f), f.after || "", f.q?.trim() || "", !!f.enStock])).digest("base64")}`,
      60_000,
      () => query(f),
    );
  let data: Awaited<ReturnType<typeof query>>;
  let sortHere = false;
  try {
    data = await read(filters);
  } catch (e) {
    if (!filters.univers || !filters.universeTerms) throw e;
    data = await read({ ...filters, universeTerms: undefined });
    sortHere = true;
  }
  return {
    items: rankBySearch(data.products.nodes, filters.q)
      .filter(
        (p) => !sortHere || universeOfCategory(categoryOfProduct(p)) === filters.univers,
      )
      .filter(
        (p) =>
          isVisible(p, rules) &&
          p.variants.nodes.length &&
          isSparePart(p) === pieces,
      )
      .map((p) => {
        const nodes = filters.enStock ? stockedFirst(p.variants.nodes) : p.variants.nodes;
        const { variant, exact } = searchedVariant(nodes, filters.q);
        const stocked = filters.enStock
          ? nodes.filter((v) => (v.inventoryQuantity ?? 0) > 0).length
          : 0;
        return listedCard(card(p, info.taxesIncluded, sourced), variant, exact || stocked === 1);
      }),
    next: data.products.pageInfo.hasNextPage
      ? data.products.pageInfo.endCursor
      : null,
  };
}

export function listedCard(
  c: CatalogCard,
  first: { id: string; title: string },
  exact = false,
): CatalogVariantCard {
  return {
    ...c,
    id: first.id,
    variantNumericId: numeric(first.id),
    variantTitle: c.variants > 1 && !exact ? "" : finish(first.title),
  };
}

export async function otherShelfCount(
  admin: Admin | null,
  filters: CatalogFilters,
): Promise<number> {
  if (!filters.q?.trim()) return 0;
  const rules = await brandRules();
  const other: CatalogFilters = {
    q: filters.q,
    tag: filters.tag,
    vendors: filters.vendors,
    rayon: shelfOf(filters.rayon) === "pieces" ? "catalogue" : "pieces",
  };
  if (!admin) return demoMatches(other, rules).length;
  const data = await gql<{ productsCount: { count: number } | null }>(
    admin,
    `query OtherShelf($query: String!) { productsCount(query: $query, limit: 1000) { count } }`,
    { query: catalogQuery(rules, other) },
  );
  return data.productsCount?.count ?? 0;
}

export async function catalogCounts(admin: Admin | null, queries: string[]): Promise<Record<string, number>> {
  const rules = await brandRules();
  const out: Record<string, number> = {};
  if (!admin) {
    for (const q of queries) out[q] = demoMatches({ q }, rules).length;
    return out;
  }
  for (let i = 0; i < queries.length; i += 25) {
    const chunk = queries.slice(i, i + 25);
    const vars = chunk.map((_, j) => `$q${j}: String!`).join(", ");
    const fields = chunk.map((_, j) => `c${j}: productsCount(query: $q${j}, limit: 1000) { count }`).join("\n");
    const data = await gql<Record<string, { count: number } | null>>(
      admin,
      `query SampleProducts(${vars}) { ${fields} }`,
      Object.fromEntries(chunk.map((q, j) => [`q${j}`, catalogQuery(rules, { q })])),
    );
    chunk.forEach((q, j) => (out[q] = data[`c${j}`]?.count ?? 0));
  }
  return out;
}

export async function catalogFacets(admin: Admin | null) {
  const rules = await brandRules();
  if (!admin)
    return {
      vendors: [...new Set(demoProducts.map((p) => p.vendor))]
        .filter((v) => rules.find((r) => r.vendor === v)?.visible !== false)
        .sort(byName),
      types: categoryCounts(demoProducts.map((p) => ({ type: p.productType, count: 0 }))).map(
        (c) => c.type,
      ),
      keywords: categoryKeywords(demoProducts.map((p) => p.productType)),
    };
  const [vendors, types] = await Promise.all([allVendors(admin), allProductTypes(admin)]);
  const hidden = new Set(rules.flatMap((r) => (r.visible ? [] : [r.vendor])));
  return {
    vendors: vendors.filter((v) => !hidden.has(v)),
    types: await presentCategories(admin, types),
    keywords: categoryKeywords(types),
  };
}

async function presentCategories(admin: Admin, types: string[]) {
  const names = new Set(
    categoryCounts(types.flatMap((type) => (isVagueType(type) ? [] : [{ type, count: 0 }]))).map(
      (c) => c.type,
    ),
  );
  for (const name of (await vagueProducts(admin, types)).keys()) names.add(name);
  return CATEGORY_NAMES.filter((n) => names.has(n));
}

export async function allProductTypes(admin: Admin | null): Promise<string[]> {
  if (!admin) return [...new Set(demoProducts.map((p) => p.productType))];
  return memo("product-types", 300000, async () => {
    const out: string[] = [];
    let after: string | null = null;
    for (let page = 0; page < 12; page++) {
      const data: {
        productTypes: {
          nodes: string[];
          pageInfo: { hasNextPage: boolean; endCursor: string };
        };
      } = await gql(
        admin,
        `query Types($after: String) {
          productTypes(first: 250, after: $after) { nodes pageInfo { hasNextPage endCursor } }
        }`,
        { after },
      );
      out.push(...data.productTypes.nodes.filter(Boolean));
      if (!data.productTypes.pageInfo.hasNextPage) break;
      after = data.productTypes.pageInfo.endCursor;
    }
    return out;
  });
}

export async function withCategoryTypes<
  F extends { type?: string; types?: string[] },
>(admin: Admin | null, filters: F): Promise<F> {
  const chosen = chosenTypes(filters);
  if (!chosen.length) return filters;
  const all = await allProductTypes(admin);
  const types = typesOfCategories(chosen, all.filter((t) => !isVagueType(t)));
  const index = admin ? await vagueProducts(admin, all) : new Map<string, string[]>();
  const ids = chosen.flatMap((c) => index.get(c) || []);
  return {
    ...filters,
    type: undefined,
    types: types.length || ids.length ? types : ["\u0000"],
    ids,
  };
}

export async function withUniverse<F extends CatalogFilters>(
  admin: Admin | null,
  filters: F,
): Promise<F> {
  if (!filters.univers || !admin) return filters;
  const all = await allProductTypes(admin);
  const index = await vagueProducts(admin, all);
  const of = (categories: string[]) => {
    const set = new Set(categories);
    return {
      types: all.filter((t) => !isVagueType(t) && set.has(categoryOf(t))),
      ids: categories.flatMap((c) => index.get(c) || []),
    };
  };
  return {
    ...filters,
    universeTerms: { mobilier: of(UNIVERSE_CATEGORIES.mobilier), luminaires: of(UNIVERSE_CATEGORIES.luminaires) },
  };
}

async function vagueProducts(admin: Admin, all: string[]): Promise<Map<string, string[]>> {
  const vague = all.filter(isVagueType);
  if (!vague.length) return new Map();
  return memo(`vague:${vague.join("|")}`, 3600000, async () => {
    const out = new Map<string, string[]>();
    const query = `(status:active OR status:draft) AND (${vague.map((t) => `product_type:${quoted(t)}`).join(" OR ")})`;
    let after: string | null = null;
    for (let page = 0; page < 8; page++) {
      const data: {
        products: {
          nodes: { id: string; title: string; productType: string }[];
          pageInfo: { hasNextPage: boolean; endCursor: string };
        };
      } = await gql(
        admin,
        `query Vague($query: String!, $after: String) {
          products(first: 250, after: $after, query: $query) {
            nodes { id title productType }
            pageInfo { hasNextPage endCursor }
          }
        }`,
        { query, after },
      );
      for (const p of data.products.nodes) {
        const name = categoryOfProduct(p);
        out.set(name, [...(out.get(name) || []), p.id.split("/").pop()!]);
      }
      if (!data.products.pageInfo.hasNextPage) break;
      after = data.products.pageInfo.endCursor;
    }
    return out;
  });
}

export async function brandFamilies(
  admin: Admin | null,
  vendors: string[],
  rayon: Shelf = "catalogue",
  enStock = false,
): Promise<{ type: string; count: number }[]> {
  const pieces = rayon === "pieces";
  if (!vendors.length) return [];
  const rules = await brandRules();
  const counts = new Map<string, number>();
  const add = (p: { productType: string; title?: string }) => {
    const name = categoryOfProduct(p);
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  };
  const ordered = () =>
    CATEGORY_NAMES.filter((n) => counts.has(n)).map((n) => ({ type: n, count: counts.get(n)! }));
  if (!admin) {
    demoProducts
      .filter((p) => vendors.includes(p.vendor) && isVisible(p, rules))
      .filter((p) => p.sparePart === pieces && (!enStock || (p.stock ?? 0) > 0))
      .forEach(add);
  } else {
    const query = catalogQuery(rules, { vendors, rayon, enStock });
    return memo(`families:${query}`, 300000, async () => {
      let after: string | null = null;
      for (let page = 0; page < 4; page++) {
        const data: {
          products: {
            nodes: { title: string; productType: string; vendor: string; status: string; tags: string[] }[];
            pageInfo: { hasNextPage: boolean; endCursor: string };
          };
        } = await gql(
          admin,
          `query Families($query: String!, $after: String) {
            products(first: 250, after: $after, query: $query) {
              nodes { title productType vendor status tags }
              pageInfo { hasNextPage endCursor }
            }
          }`,
          { query, after },
        );
        data.products.nodes
          .filter((p) => isVisible(p, rules) && isSparePart(p) === pieces)
          .forEach(add);
        if (!data.products.pageInfo.hasNextPage) break;
        after = data.products.pageInfo.endCursor;
      }
      return ordered();
    });
  }
  return ordered();
}

type VendorPage = {
  nodes: string[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

export async function readVendors(admin: Admin) {
  const vendors = new Set<string>();
  const cursors = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const data: { productVendors: VendorPage } = await gql(
      admin,
      `query Vendors($after: String) {
        productVendors(first: 250, after: $after) { nodes pageInfo { hasNextPage endCursor } }
      }`,
      { after },
    );
    const page = data.productVendors;
    for (const name of page.nodes) if (name) vendors.add(name);
    if (!page.pageInfo.hasNextPage) return [...vendors];
    after = page.pageInfo.endCursor;
    if (!after || cursors.has(after)) throw Error("Pagination des marques interrompue.");
    cursors.add(after);
  }
}

export async function allVendors(admin: Admin | null) {
  if (!admin) return [...new Set(demoProducts.map((p) => p.vendor))].sort(byName);
  return memo("vendors:all", 300000, () => readVendors(admin));
}

type ProductMediaPage = {
  nodes: ProductMedia[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

const mediaPageFields = `
  nodes { ... on MediaImage { alt image { url altText } } }
  pageInfo { hasNextPage endCursor }
`;

// Le dessin peut suivre toutes les photos de finition. Une page de médias
// indisponible ne doit pas empêcher l'ouverture de la fiche déjà chargée.
async function moreProductMedia(admin: Admin, id: string, first: ProductMediaPage) {
  const nodes: ProductMedia[] = [];
  const seen = new Set<string>();
  let page = first;
  while (page.pageInfo?.hasNextPage) {
    const after = page.pageInfo.endCursor;
    if (!after || seen.has(after)) break;
    seen.add(after);
    const data = await gql<{ product: { media: ProductMediaPage } | null }>(
      admin,
      `query MoreProductMedia($id: ID!, $after: String!) {
         product(id: $id) { media(first: 250, after: $after) { ${mediaPageFields} } }
       }`,
      { id, after },
    ).catch(() => null);
    const next = data?.product?.media;
    if (!next?.nodes?.length) break;
    page = next;
    nodes.push(...page.nodes);
  }
  return nodes;
}

type VariantPage = {
  nodes: {
    id: string;
    title: string;
    sku: string | null;
    price: string;
    selectedOptions: { name: string; value: string }[];
    media: { nodes: { preview: { image: { url: string } | null } | null }[] };
  }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

const variantPageFields = `
  nodes { id title sku price selectedOptions { name value } media(first: 1) { nodes { preview { image { url } } } } }
  pageInfo { hasNextPage endCursor }
`;

// La fiche et l'ajout au devis doivent retrouver toutes les finitions,
// même si le produit n'a aucune pièce de rechange.
async function completeVariants(admin: Admin, id: string, first: VariantPage) {
  const nodes = [...first.nodes];
  const seen = new Set<string>();
  let page = first;
  while (page.pageInfo.hasNextPage) {
    const after = page.pageInfo.endCursor;
    if (!after || seen.has(after)) throw new CatalogDataError(id);
    seen.add(after);
    const data = await gql<{ product: { variants: VariantPage } | null }>(
      admin,
      `query MoreProductVariants($id: ID!, $after: String!) {
         product(id: $id) { variants(first: 100, after: $after) { ${variantPageFields} } }
       }`,
      { id, after },
    );
    if (!data.product) throw new CatalogDataError(id);
    page = data.product.variants;
    nodes.push(...page.nodes);
  }
  return nodes;
}

/** Fiche d'un produit. `specs: false` pour un ajout au devis : les
 * caractéristiques coûtent cher en points Shopify et ne servent qu'à la fiche. */
export async function getCatalogProduct(
  admin: Admin | null,
  numericId: string,
  { specs: withSpecs = true, cached = false }: { specs?: boolean; cached?: boolean } = {},
): Promise<CatalogProduct | null> {
  if (!/^\d{1,20}$/.test(numericId)) return null;
  const rules = await brandRules();
  if (!admin) {
    const p = demoProducts.find((x) => x.numericId === numericId);
    if (!p || !isVisible(p, rules)) return null;
    const part = withSpecs && demoProducts.find((x) => x.numericId === demoParts.get(numericId));
    if (!part || !part.sparePart || !isVisible(part, rules)) return p;
    return { ...p, spareParts: [{
      numericId: part.numericId,
      title: part.title,
      skus: numericId === "102" ? ["DEMO-102-1"] : undefined,
    }] };
  }
  const read = () =>
    Promise.all([
      shopInfo(admin),
    !withSpecs
      ? { product: null }
      : gql<{ product: { metafields: { nodes: RawMetafield[] } } | null }>(
      admin,
      `query CatalogSpecs($id: ID!) {
        product(id: $id) {
          metafields(first: 50) {
            nodes { namespace key type value definition { name }
              references(first: 4) { nodes { ... on Metaobject { displayName } } } }
          }
        }
      }`,
      { id: `gid://shopify/Product/${numericId}` },
    ).catch(() => ({ product: null })),
      gql<{
    product:
      | (RawCard & {
          description: string;
          media: ProductMediaPage;
          options: { name: string; values: string[] }[];
          parts: { value: string } | null;
          variants: VariantPage;
        })
      | null;
  }>(
    admin,
    `query CatalogProduct($id: ID!) {
      product(id: $id) {
        ${cardFields}
        description
        media(first: ${withSpecs ? 250 : 20}) { ${mediaPageFields} }
        options { name values }
        parts: metafield(namespace: "mikado_pro", key: "spare_parts") { value }
        variants(first: 100) { ${variantPageFields} }
      }
    }`,
    { id: `gid://shopify/Product/${numericId}` },
  ),
    ]);
  const [info, specs, data] = cached
    ? await memo(`product:${numericId}:${withSpecs}`, 60_000, read)
    : await read();
  const p = data.product;
  if (!p || !isVisible(p, rules)) return null;
  const remaining = () => completeVariants(admin, p.id, p.variants);
  const variants = p.variants?.pageInfo?.hasNextPage
    ? await (cached ? memo(`finishes:${numericId}:${p.variants.pageInfo.endCursor}`, 60_000, remaining) : remaining())
    : p.variants?.nodes ?? [];
  const productVariants = variants.flatMap((v) => {
    try {
      return [{
        id: v.id,
        title: v.title,
        sku: v.sku || "",
        price: netPrice(v.price, info.taxesIncluded),
        options: v.selectedOptions ?? [],
        image: v.media?.nodes[0]?.preview?.image?.url || "",
      }];
    } catch (e) {
      console.error(`[catalogue] fiche ${numericId}, variante ${v.id} écartée :`, e);
      return [];
    }
  });
  if (!productVariants.length) throw new CatalogDataError(numericId);
  const prices = productVariants.map((v) => v.price);
  let base: CatalogCard;
  const sourced = await sourcedBrands();
  try {
    base = card(p, info.taxesIncluded, sourced);
  } catch {
    base = card({ ...p, priceRangeV2: null }, info.taxesIncluded, sourced);
  }
  const readParts = () => compatibleParts(admin, base, p.parts?.value, (part) => isVisible(part, rules));
  const readMedia = () => moreProductMedia(admin, p.id, p.media);
  const [spareParts, extraMedia] = await Promise.all([
    withSpecs && p.parts?.value
      ? (cached ? memo(`parts:${numericId}`, 60_000, readParts) : readParts()).catch(() => [])
      : [],
    withSpecs && p.media?.pageInfo?.hasNextPage
      ? cached ? memo(`media:${numericId}:${p.media.pageInfo.endCursor}`, 60_000, readMedia) : readMedia()
      : [],
  ]);
  return {
    ...base,
    spareParts,
    publicTags: [...new Set(p.tags?.filter(tagLabel) ?? [])],
    minPrice: Number.isFinite(base.minPrice) ? base.minPrice : Math.min(...prices),
    maxPrice: Number.isFinite(base.maxPrice) ? base.maxPrice : Math.max(...prices),
    hiddenVariants: variants.length - productVariants.length,
    description: p.description ?? "",
    ...specsAndCategories(specs.product?.metafields.nodes || []),
    models3d: withSpecs
      ? productModels3d(specs.product?.metafields.nodes || [], p.vendor, brandLibraries(rules))
      : null,
    ...splitProductMedia(p, [...(p.media?.nodes ?? []), ...extraMedia],
      p.options?.filter((o) => o.values.length > 1).length > 1 ? productVariants : []),
    options: (p.options ?? []).filter((o) => o.name !== "Title"),
    productVariants,
  };
}

function specsAndCategories(fields: RawMetafield[]) {
  let priceCategories: PriceCategories | null = null;
  const kept = fields.map((m) => {
    if (m.namespace !== "custom" || m.key !== "product_features" || priceCategories) return m;
    const split = splitPriceCategories(m.value || "");
    priceCategories = split.categories;
    return { ...m, value: split.rest };
  });
  return { specs: productSpecs(kept), priceCategories };
}

/** Fiche dont aucune variante n'est lisible : erreur fournisseur explicite. */
export class CatalogDataError extends KeyedError {
  constructor(readonly numericId: string) {
    super("Les données de cette fiche sont incomplètes dans Shopify.");
    this.name = "CatalogDataError";
  }
}

const swatch = (color: string, label: string) =>
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${jeton("--taille-800")}" height="${jeton("--taille-800")}" viewBox="0 0 800 800"><rect width="800" height="800" fill="${color}"/><text x="400" y="420" font-family="Inter,Arial" font-size="44" fill="${jeton("--couleur-ffffff")}" text-anchor="middle">${label}</text></svg>`,
  );


const DEMO_LEAD = ["3-4 semaines", "7-10 jours ouvrés", null];
/** Stocks fictifs : quelques fiches au magasin, comme dans la boutique. */
const DEMO_STOCK: ReadonlyMap<number, number> = new Map([
  [101, 4], [103, 1], [107, 12], [108, 2], [110, 6],
  // Catalogue réaliste (APP_DEMO_CATALOGUE=reel).
  [204, 1], [206, 3], [211, 8], [214, 6], [226, 2], [234, 1],
]);
const DEMO_SOURCED = new Set(["Maison Exemple", "Lumière Douce", "Objets Calmes"]);

function demo(
  n: number,
  title: string,
  vendor: string,
  productType: string,
  status: "ACTIVE" | "DRAFT",
  color: string,
  variants: [string, number, string?][],
  tags: string[] = [],
): CatalogProduct {
  const productVariants = variants.map(([t, price, sku], i) => ({
    id: `gid://shopify/ProductVariant/9${n}0${i}`,
    title: t,
    sku: sku || `DEMO-${n}-${i + 1}`,
    price,
    options: [{ name: "Finition", value: t }],
    image: "",
  }));
  const prices = productVariants.map((v) => v.price);
  const image = demoIllustration(productType, color, n);

  return {
    id: `gid://shopify/Product/${n}`,
    numericId: String(n),
    title,
    vendor,
    productType,
    status,
    image,
    imageAlt: title,
    minPrice: Math.min(...prices),
    maxPrice: Math.max(...prices),
    variants: productVariants.length,
    mediaCount: 2,
    leadTime: leadTimeLabel(DEMO_LEAD[n % DEMO_LEAD.length], vendor, DEMO_SOURCED),
    publicTags: /canapé|fauteuil/i.test(productType) ? ["Salon", "Tissu"]
      : /table|tabouret/i.test(productType) ? ["Salle à manger"] : tags.filter(tagLabel),
    sparePart: isSparePart({ title, vendor, productType, tags }),
    stock: DEMO_STOCK.get(n) ?? 0,
    description: `${title} de ${vendor}. Fiche fictive pour la démonstration : dimensions, matières et finitions viennent de Shopify en réel.`,
    designer: "Studio fictif",
    ...specsAndCategories(demoSpecs(n)),
    models3d: productModels3d(demoSpecs(n), vendor),
    images: [
      { url: image, alt: title },
      { url: swatch(jeton("--couleur-8a8577"), "Détail"), alt: `${title}, détail` },
    ],
    options: [{ name: "Finition", values: variants.map(([t]) => t) }],
    productVariants,
  };
}

function demoSpecs(n: number): RawMetafield[] {
  const f = (key: string, name: string, value: string, type = "single_line_text_field"): RawMetafield => ({
    namespace: "custom",
    key,
    type,
    value,
    definition: { name },
  });
  return [
    f("width_cm", "Largeur (cm)", String(40 + (n % 5) * 10), "number_decimal"),
    f("depth_cm", "Profondeur (cm)", "52", "number_decimal"),
    f("height_cm", "Hauteur totale (cm)", "78.5", "number_decimal"),
    f("material", "Matériaux / Finitions", "Bois massif huilé ; assise tapissée"),
    f("designer", "Designer", "Studio fictif"),
    f("origin", "Fabrication / Origine", "Fabriqué au Danemark"),
    f("warranty", "Garantie", "2 ans"),
    ...(n === 109
      ? [
          f(
            "product_features",
            "Caractéristiques produit",
            "Housse amovible, patins feutre. Tissus par catégorie de prix : Tissu catégorie 1 : Grain, Hot Madison, Re-wool, Remix. Tissu catégorie 2 : Asator, Barnum, Canvas, Fiord, Yoredale. Tissu catégorie 3 : Clay, Hallingdal, Mylla, Steelcut Trio, Tonus. Tissu catégorie 4 : Beda, Cifrado, Ecriture, Moss, Vidar. Tissu catégorie 5 : Gentle, Karakorum, Saxion, Sisu. Tissu catégorie 6 : Fuse.",
          ),
        ]
      : []),
    f("product_fact_sheet_url", "Fiche technique", "https://example.com/fiche.pdf"),
    ...(n % 2
      ? [
          f(
            "models_3d",
            "Modèles 3D",
            JSON.stringify({
              files: [
                { format: "DWG", url: "https://example.com/modele.dwg" },
                { format: "SKP", url: "https://example.com/modele.skp" },
              ],
            }),
            "json",
          ),
        ]
      : []),
  ];
}

const DEMO_COLORS = [jeton("--couleur-6b5b4b"), jeton("--couleur-4b5b6b"), jeton("--couleur-b08a3e"), jeton("--couleur-2f2f2f"), jeton("--couleur-7d6e5a"), jeton("--couleur-5a6e7d"), jeton("--couleur-9aa39a"), jeton("--couleur-3e4a3e")];

const realDemo = (): CatalogProduct[] =>
  DEMO_REEL.map(([n, title, vendor, type, variants]) =>
    demo(n, title, vendor, type, "ACTIVE", DEMO_COLORS[n % DEMO_COLORS.length], variants.map(([t, sku, euros]) => [t, Math.round(euros * 100), sku])),
  );

const demoParts = new Map([["101", "110"], ["102", "112"], ["103", "111"]]);

export const demoProducts: CatalogProduct[] = process.env.APP_DEMO_CATALOGUE === "reel" ? realDemo() : [
  demo(101, "Chaise Noma", "Maison Exemple", "Chaises", "ACTIVE", jeton("--couleur-6b5b4b"), [["Chêne naturel", 24000], ["Noyer", 27500]]),
  demo(102, "Table Épure", "Maison Exemple", "Tables", "ACTIVE", jeton("--couleur-4b5b6b"), [["Ø 80 cm", 89000], ["Ø 120 cm", 129000]]),
  demo(103, "Suspension Halo", "Lumière Douce", "Luminaires", "ACTIVE", jeton("--couleur-b08a3e"), [["Laiton", 42000]]),
  demo(104, "Lampadaire Arc", "Lumière Douce", "Luminaires", "ACTIVE", jeton("--couleur-2f2f2f"), [["Noir mat", 61000], ["Blanc", 61000]]),
  demo(105, "Fauteuil Dune", "Atelier Nord", "Fauteuils", "DRAFT", jeton("--couleur-7d6e5a"), [["Bouclé écru", 185000], ["Cuir cognac", 239000]]),
  demo(106, "Canapé Basse", "Atelier Nord", "Canapés", "DRAFT", jeton("--couleur-5a6e7d"), [["3 places", 420000]]),
  demo(107, "Vase Galet", "Objets Calmes", "Décoration", "ACTIVE", jeton("--couleur-9aa39a"), [["Grès", 6500]]),
  demo(108, "Étagère Ligne", "Maison Exemple", "Rangement", "ACTIVE", jeton("--couleur-3e4a3e"), [["Frêne", 74000]]),
  demo(109, "Élément de canapé Modulo 119 × 97 cm", "Atelier Nord", "Canapés", "ACTIVE", jeton("--couleur-8a7f70"), [["Moss 0014", 312000], ...[1, 2, 3, 4, 5, 6].map((c): [string, number] => [`Tissu catégorie ${c}`, 290000 + c * 11000])]),
  // Pièces détachées : rangées dans le catalogue à part.
  demo(110, "Patins de chaise Noma (Lot de 4)", "Maison Exemple", "Patin de meuble", "ACTIVE", jeton("--couleur-a89f91"), [["Feutre", 1800], ["Plastique", 1200]], ["piece-de-rechange"]),
  demo(111, "Pièce de rechange Abat-jour verre pour Suspension Halo", "Lumière Douce", "Pièce de rechange", "ACTIVE", jeton("--couleur-c9b27a"), [["Opale", 9500]], ["piece-de-rechange"]),
  demo(112, "Visserie de table Épure", "Maison Exemple", "Vis de table", "DRAFT", jeton("--couleur-55606b"), [["Inox", 2400]], ["piece-de-rechange"]),
];

// Les grilles partagent leurs vignettes entre pages. La liste source conserve
// le SVG original pour identifier et enregistrer les inspirations.
export function demoThumbnail(image: string) {
  const key = createHash("sha256").update(image).digest("hex").slice(0, 20);
  return `/demo/illustrations/${key}.svg`;
}

export function demoMatches(filters: CatalogFilters, rules: BrandRule[]) {
  const words = literalFold(filters.q || "").split(/\s+/).filter(Boolean);
  const types = chosenTypes(filters);
  const pieces = shelfOf(filters.rayon) === "pieces";
  return demoProducts
      .filter((p) => isVisible(p, rules))
      .filter((p) => p.sparePart === pieces)
      .filter((p) => !filters.tag || p.publicTags?.includes(filters.tag))
      .filter((p) => !filters.enStock || (p.stock ?? 0) > 0)
      .filter((p) => !filters.univers || universeOfCategory(categoryOfProduct(p)) === filters.univers)
      .filter((p) => !filters.vendors?.length || filters.vendors.includes(p.vendor))
      .filter(
        (p) =>
          !types.length ||
          types.includes(p.productType) ||
          types.includes(categoryOfProduct(p)),
      )
      // Chaque mot cherché doit se trouver, comme dans la recherche Shopify
      .filter((p) => {
        if (!words.length) return true;
        const variants = p.productVariants.map((v) => `${v.sku} ${finish(v.title)}`).join(" ");
        const text = literalFold(`${p.title} ${p.vendor} ${p.productType} ${variants}`);
        return words.every((w) => text.includes(w));
      });
}

function demoList(filters: CatalogFilters & { after?: string }, rules: BrandRule[]) {
  const q = (filters.q || "").toLowerCase().trim();
  const all = demoMatches(filters, rules)
      .map(({ description: _d, images: _i, options: _o, specs: _s, models3d: _m, priceCategories: _pc, productVariants, ...c }) => {
        const { variant, exact } = searchedVariant(productVariants, q);
        return listedCard(c, variant, exact);
      });
  if (filters.sort?.startsWith("prix-"))
    all.sort((a, b) => (a.minPrice - b.minPrice) * (filters.sort === "prix-desc" ? -1 : 1));
  const start = Number(filters.after) || 0,
    end = start + CATALOG_PAGE;
  return {
    items: all.slice(start, end),
    // SAFETY: le curseur suivant est une chaîne, ou null en fin de liste.
    next: end < all.length ? String(end) : (null as string | null),
  };
}

type SampleProduct = Pick<RawCard, "id" | "title" | "vendor" | "productType" | "tags" | "status" | "featuredMedia"> & {
  options: Parameters<typeof sampleGroup>[2];
  variants: {
    nodes: (Parameters<typeof sampleGroup>[1][number] & {
      media: { nodes: { image?: { url: string } | null }[] };
    })[];
    pageInfo: { hasNextPage: boolean };
  };
};

/** Une page de références et de finitions, sans charger les fiches une à une. */
export async function listSampleFinishes(admin: Admin | null, q: string, after: string) {
  const rules = await brandRules();
  const first = 12;
  if (!admin) {
    const list = demoMatches({ q }, rules);
    const start = /^\d+$/.test(after) ? Number(after) : 0;
    const end = start + first;
    return {
      items: list.slice(start, end).map((p) => sampleGroup(
        { id: p.numericId, title: p.title, vendor: p.vendor, image: demoThumbnail(p.image) }, p.productVariants, [], false, q,
      )),
      next: end < list.length ? String(end) : null,
    };
  }
  const query = catalogQuery(rules, { q });
  const key = createHash("sha256").update(JSON.stringify([query, after])).digest("hex");
  const { products } = await memo("sample-finishes:" + key, 60000, () => gql<{
    products: { nodes: SampleProduct[]; pageInfo: { hasNextPage: boolean; endCursor: string } };
  }>(admin, `query SampleFinishes($query: String!, $first: Int!, $after: String, $sort: ProductSortKeys!) {
    products(first: $first, after: $after, query: $query, sortKey: $sort) {
      nodes {
        id title vendor productType tags status
        featuredMedia { preview { image { url altText } } }
        options { name optionValues { name swatch { color } } }
        variants(first: 24) {
          nodes {
            id title sku selectedOptions { name value }
            media(first: 1) { nodes { ... on MediaImage { image { url } } } }
          }
          pageInfo { hasNextPage }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`, { query, first, after: after || null, sort: q ? "RELEVANCE" : "TITLE" }));
  return {
    items: rankBySearch(products.nodes, q)
      .filter((p) => isVisible(p, rules) && !isSparePart(p) && p.variants.nodes.length)
      .map((p) => sampleGroup(
        { id: numeric(p.id), title: p.title, vendor: p.vendor, image: p.featuredMedia?.preview?.image?.url || "" },
        p.variants.nodes.map(({ media, ...v }) => ({ ...v, image: media.nodes[0]?.image?.url })),
        p.options, p.variants.pageInfo.hasNextPage, q,
      )),
    next: products.pageInfo.hasNextPage ? products.pageInfo.endCursor : null,
  };
}

export type BrandCount = { count: number; parts: number };
const brandCountsSchema = z.record(
  z.string(),
  z.object({ count: z.number(), parts: z.number() }),
) satisfies z.ZodType<Record<string, BrandCount>>;

/** Liste des marques gardée en base par `cached`. */
export const vendorListSchema = z.array(z.string());

export async function brandCounts(
  admin: Admin | null,
  vendors: string[],
  rules: BrandRule[],
): Promise<Record<string, BrandCount>> {
  if (!vendors.length) return {};
  if (!admin) {
    return Object.fromEntries(vendors.map((v) => {
      const products = demoProducts.filter((p) => p.vendor === v && isVisible(p, rules));
      const parts = products.filter((p) => p.sparePart).length;
      return [v, { count: products.length - parts, parts }];
    }));
  }
  // Aucun média produit n’est demandé pour l’annuaire. Une erreur de comptage
  // ne doit pas faire disparaître les marques ni les ressources.
  const chunks: { names: string[]; variables: Record<string, string>; query: string }[] = [];
  for (let i = 0; i < vendors.length; i += 20) {
    const names = vendors.slice(i, i + 20);
    const variables: Record<string, string> = {};
    for (const [j, vendor] of names.entries()) {
      variables[`c${j}`] = catalogQuery(rules, { vendors: [vendor] });
      variables[`s${j}`] = catalogQuery(rules, { vendors: [vendor], rayon: "pieces" });
    }
    const keys = Object.keys(variables);
    const params = keys.map((k) => `$${k}: String!`).join(", ");
    const fields = keys.map((k) => `${k}: productsCount(query: $${k}) { count }`).join("\n");
    chunks.push({ names, variables, query: `query BrandCounts(${params}) { ${fields} }` });
  }
  const key = "brand-counts:" + createHash("sha256").update(JSON.stringify(chunks)).digest("hex").slice(0, 32);
  return cached(key, 3600000, brandCountsSchema, async () => {
    const results = await Promise.all(chunks.map(async ({ names, query, variables }) => {
      const data = await gql<Record<string, { count: number }>>(admin, query, variables);
      return names.map((vendor, j) => [
        vendor, { count: data[`c${j}`].count, parts: data[`s${j}`].count },
      ] as const);
    }));
    return Object.fromEntries(results.flat());
  });
}

function byName(a: string, b: string) {
  return a.localeCompare(b, "fr", { sensitivity: "base" });
}
