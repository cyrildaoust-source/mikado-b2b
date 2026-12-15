import { rankBySearch } from "../domain/search-rank";
import { createHash } from "node:crypto";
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
import { gql, searchPrefix, shopInfo, type Admin } from "./shopify-api.server";
import { productSpecs, type RawMetafield, type SpecGroup } from "../domain/specs";
import { splitPriceCategories, type PriceCategories } from "../domain/price-categories";
import { productModels3d, type Models3d } from "../domain/models3d";
import { brandLibraries, type BrandRow } from "../domain/brand-page";
import { leadTimeLabel } from "../domain/lead-time";
import { sourcedBrands } from "./lead-times.server";
import { isSparePart, shelfOf, shelfQuery, type Shelf } from "../domain/spare-parts";
import { KeyedError } from "../lib/keyed-error";
import { jeton } from "../design/jetons";

// Catalogue pro : lecture côté serveur des fiches Shopify, actives et en brouillon
// (gold ou non), avec les marques que Mikado Deco masque. Rien n'est publié.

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
  /** Délai de la marque posé sur la fiche (« Délai marque : 4-5 semaines »), ou null. */
  leadTime: string | null;
  /** Pièce détachée : rangée dans le catalogue à part (`app/domain/spare-parts.ts`). */
  sparePart: boolean;
  /** Pièces en stock au magasin, toutes finitions (stock Shopify), ou null si inconnu. */
  stock?: number | null;
  /** Designer (métachamp custom.designer), quand la lecture l'a demandé. */
  designer?: string;
  /** Fiche du catalogue = une variante : identifiant numérique et nom de finition. */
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
  description: string;
  /** Dimensions, matériaux et autres caractéristiques, groupées. */
  specs: SpecGroup[];
  /** Fichiers 3D pour les plans des architectes, ou la bibliothèque de la marque. */
  models3d: Models3d | null;
  images: { url: string; alt: string }[];
  options: { name: string; values: string[] }[];
  productVariants: CatalogVariant[];
  /** Tissus par catégorie de prix, tirés de custom.product_features. */
  priceCategories: PriceCategories | null;
  /** Variantes écartées parce que leurs données Shopify sont illisibles. */
  hiddenVariants?: number;
};

const quoted = (v: string) => '"' + v.replace(/[\\"]/g, "\\$&") + '"';

/** Requête de recherche Shopify qui limite le catalogue à ce que Mikado Deco ouvre aux pros. */
export function visibilityQuery(rules: BrandRule[], status = "status") {
  const hidden = rules.flatMap((r) => (r.visible ? [] : [r.vendor]));
  return `((${[`(${status}:active OR ${status}:draft)`, ...hidden.map((v) => `-vendor:${quoted(v)}`)].join(" AND ")}))`;
}

/** Familles choisies : `types` (plusieurs) et l'ancien `type` (une seule). */
export function chosenTypes(filters: { type?: string; types?: string[] }) {
  return [
    ...new Set([...(filters.types || []), filters.type || ""].filter(Boolean)),
  ];
}

/** Cartes par page : multiple de 2, 3, 4, 5 et 6 colonnes. */
export const CATALOG_PAGE = Math.min(
  Math.max(Number(process.env.CATALOG_PAGE_SIZE) || 60, 1),
  100,
);

export type CatalogFilters = {
  vendors?: string[];
  type?: string;
  types?: string[];
  q?: string;
  /** Fiches au type vague rangées dans la catégorie choisie, par identifiant. */
  ids?: string[];
  /** Rayon : le catalogue principal (par défaut) ou les pièces détachées. */
  rayon?: Shelf;
  /** Onglet « En stock » (Cyril, 11/12/2026) : fiches dont Shopify compte au
   * moins une pièce au magasin. Le stock est celui de la caisse et des réceptions. */
  enStock?: boolean;
  /** Univers (Cyril, 11/12/2026) : mobilier, luminaires ou objets ; sans univers, tout. */
  univers?: Universe;
  /** Types et fiches au type vague du mobilier et des luminaires, résolus par withUniverse. */
  universeTerms?: Record<"mobilier" | "luminaires", { types: string[]; ids: string[] }>;
};

/** Terme Shopify d'un univers : les types du mobilier ou des luminaires (et
 * leurs fiches au type vague, rangées d'après leur titre), ou tout le reste pour
 * les objets. Une catégorie choisie suffit : le terme n'est alors pas ajouté. */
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

/** Terme Shopify de l'onglet « En stock » : stock total de la fiche positif. */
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
  // Une catégorie : ses types, plus les fiches au type vague rangées d'après
  // leur titre (par identifiant).
  const ids = filters.ids || [];
  if (types.length || ids.length)
    parts.push(
      `(${[...types.map((t) => `product_type:${quoted(t)}`), ...ids.map((id) => `id:${id}`)].join(" OR ")})`,
    );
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

/** Prix public HTVA en centimes, à partir du prix catalogue (TVAC si la boutique l'est). */
export function netPrice(amount: string, taxesIncluded: boolean) {
  return taxesIncluded ? Math.round(cents(amount) / 1.21) : cents(amount);
}

export async function brandRules(): Promise<BrandRule[]> {
  // Sans les octets du logo : servis à part par /app/marques/logo.
  return db.brandSetting.findMany({ orderBy: { vendor: "asc" }, omit: { logo: true } });
}

export const cardFields = `id title vendor productType status tags
  featuredMedia { preview { image { url altText } } }
  priceRangeV2 { minVariantPrice { amount } maxVariantPrice { amount } }
  variantsCount { count }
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

/** Onglet « En stock » : la carte présente une finition qui est au magasin. */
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

/** Catalogue pro : une carte par produit, sa photo principale (le packshot),
 * et ses finitions à choisir au moment de l'ajout. Rien ne change dans Shopify. */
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
      // Une recherche peut viser une référence : il faut les variantes pour la trouver.
      // En stock : toutes les finitions, pour présenter celle qui est au magasin.
      variants: f.q?.trim() || f.enStock ? 100 : 1,
    },
  );
  // Univers : si Shopify refusait la longue liste de types, la page se lit sans
  // elle et se trie ici, d'après la catégorie de chaque fiche.
  // La même page du catalogue (mêmes filtres, même recherche) est gardée une
  // minute : retour depuis une fiche, filtre décoché puis recoché, page
  // préchargée au survol puis ouverte.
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
      // La requête trie déjà les rayons ; ce filtre garde la même règle si
      // Shopify lisait la recherche autrement.
      .filter(
        (p) =>
          isVisible(p, rules) &&
          p.variants.nodes.length &&
          isSparePart(p) === pieces,
      )
      .map((p) => {
        const nodes = filters.enStock ? stockedFirst(p.variants.nodes) : p.variants.nodes;
        const { variant, exact } = searchedVariant(nodes, filters.q);
        // En stock, une seule finition au magasin : la carte la nomme.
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

/** Carte du catalogue : l'identifiant est celui de la première variante, ajoutée
 * telle quelle quand le produit n'a qu'une finition. Une référence cherchée
 * exactement donne sa variante, nommée sur la carte et présélectionnée. */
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

/**
 * Fiches de l'autre rayon qui répondent à la même recherche : le catalogue
 * signale « 12 pièces détachées correspondent aussi » (et l'inverse), pour qu'une
 * pièce cherchée par son nom ou sa référence ne paraisse pas introuvable.
 */
export async function otherShelfCount(
  admin: Admin | null,
  filters: CatalogFilters,
): Promise<number> {
  if (!filters.q?.trim()) return 0;
  const rules = await brandRules();
  const other: CatalogFilters = {
    q: filters.q,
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

/**
 * Nombre de fiches que la recherche du catalogue montre pour chaque mot cherché
 * (rayon principal, marques visibles), lu en une requête par lot de 25.
 */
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
  const [data, types] = await Promise.all([shopVendors(admin), allProductTypes(admin)]);
  const hidden = new Set(rules.flatMap((r) => (r.visible ? [] : [r.vendor])));
  return {
    vendors: data.productVendors.nodes.filter((v) => v && !hidden.has(v)),
    // Catégories du site (Cyril, 10/12/2026), pas les 700 types Shopify.
    types: await presentCategories(admin, types),
    keywords: categoryKeywords(types),
  };
}

/** Marques de la boutique (liste Shopify), gardées cinq minutes. */
function shopVendors(admin: Admin) {
  return memo("facets", 300000, () =>
    gql<{ productVendors: { nodes: string[] } }>(
      admin,
      `query Facets { productVendors(first: 250) { nodes } }`,
    ),
  );
}

/**
 * Marques montrées aux architectes : celles de la boutique, sans les marques
 * masquées. La page « Marques » n'a besoin que de cette liste ; elle passait
 * par les filtres complets du catalogue (catégories, fiches au type vague).
 */
export async function visibleVendors(admin: Admin | null): Promise<string[]> {
  if (!admin) return (await catalogFacets(admin)).vendors;
  const [rules, data] = await Promise.all([brandRules(), shopVendors(admin)]);
  const hidden = new Set(rules.flatMap((r) => (r.visible ? [] : [r.vendor])));
  return data.productVendors.nodes.filter((v) => v && !hidden.has(v));
}

/** Catégories qui ont au moins une fiche : par leurs types précis, et par
 * les fiches au type vague rangées d'après leur titre. */
async function presentCategories(admin: Admin, types: string[]) {
  const names = new Set(
    categoryCounts(types.flatMap((type) => (isVagueType(type) ? [] : [{ type, count: 0 }]))).map(
      (c) => c.type,
    ),
  );
  for (const name of (await vagueProducts(admin, types)).keys()) names.add(name);
  return CATEGORY_NAMES.filter((n) => names.has(n));
}

/** Tous les types de produit de la boutique (plus de 700 : quatre pages et
 * plus), gardés 5 minutes. Ils servent à traduire une catégorie choisie en
 * types pour la recherche Shopify. */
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

/** Filtres du catalogue avec les catégories choisies traduites en types Shopify. */
export async function withCategoryTypes<
  F extends { type?: string; types?: string[] },
>(admin: Admin | null, filters: F): Promise<F> {
  const chosen = chosenTypes(filters);
  if (!chosen.length) return filters;
  const all = await allProductTypes(admin);
  const types = typesOfCategories(chosen, all.filter((t) => !isVagueType(t)));
  const index = admin ? await vagueProducts(admin, all) : new Map<string, string[]>();
  const ids = chosen.flatMap((c) => index.get(c) || []);
  // Une catégorie sans aucune fiche ne doit pas ouvrir tout le catalogue.
  return {
    ...filters,
    type: undefined,
    types: types.length || ids.length ? types : ["\u0000"],
    ids,
  };
}

/** Univers choisi : les types du mobilier et des luminaires, et leurs fiches au type vague. */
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

/** Fiches au type vague (« Accessoire », « Mobilier », type inconnu des
 * règles) rangées d'après leur titre : catégorie → identifiants. Gardé une
 * heure ; quelques centaines de fiches, lues par pages de 250. */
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

/** Catégories des marques choisies, avec le nombre de fiches visibles (jusqu'à 1 000 fiches lues). */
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
  // Chaque fiche compte dans sa catégorie (type, ou titre si le type est vague).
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
    // Jusqu'à quatre pages de 250 fiches : gardé 5 minutes par choix de marques.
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

export async function allVendors(admin: Admin | null) {
  if (!admin) return [...new Set(demoProducts.map((p) => p.vendor))].sort(byName);
  const data = await gql<{ productVendors: { nodes: string[] } }>(
    admin,
    `query Vendors { productVendors(first: 250) { nodes } }`,
  );
  return data.productVendors.nodes.filter(Boolean);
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
    return p && isVisible(p, rules) ? p : null;
  }
  // Caractéristiques et fiche : deux lectures Shopify indépendantes, lancées
  // ensemble (elles se suivaient, la fiche attendait la somme des deux).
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
          media: {
            nodes: { image?: { url: string; altText: string | null } | null }[];
          };
          options: { name: string; values: string[] }[];
          variants: {
            nodes: {
              id: string;
              title: string;
              sku: string | null;
              price: string;
              selectedOptions: { name: string; value: string }[];
              media: { nodes: { preview: { image: { url: string } | null } | null }[] };
            }[];
          };
        })
      | null;
  }>(
    admin,
    `query CatalogProduct($id: ID!) {
      product(id: $id) {
        ${cardFields}
        description
        media(first: 20) { nodes { ... on MediaImage { image { url altText } } } }
        options { name values }
        variants(first: 100) { nodes { id title sku price selectedOptions { name value } media(first: 1) { nodes { preview { image { url } } } } } }
      }
    }`,
    { id: `gid://shopify/Product/${numericId}` },
  ),
    ]);
  // Page de la fiche : la lecture est gardée une minute, le temps de passer
  // d'une finition à l'autre ou de revenir du catalogue. Un ajout au devis
  // relit toujours Shopify (cached absent).
  const [info, specs, data] = cached
    ? await memo(`product:${numericId}:${withSpecs}`, 60_000, read)
    : await read();
  const p = data.product;
  if (!p || !isVisible(p, rules)) return null;
  // Constat 06 : une variante illisible (prix, options) ne fait plus tomber la
  // fiche. Elle est écartée et signalée ; les variantes fiables restent.
  const productVariants = (p.variants?.nodes ?? []).flatMap((v) => {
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
  return {
    ...base,
    // Fourchette refaite sur les variantes fiables, au besoin.
    minPrice: Number.isFinite(base.minPrice) ? base.minPrice : Math.min(...prices),
    maxPrice: Number.isFinite(base.maxPrice) ? base.maxPrice : Math.max(...prices),
    hiddenVariants: (p.variants?.nodes.length ?? 0) - productVariants.length,
    description: p.description ?? "",
    ...specsAndCategories(specs.product?.metafields.nodes || []),
    models3d: withSpecs
      ? productModels3d(specs.product?.metafields.nodes || [], p.vendor, brandLibraries(rules))
      : null,
    images: (p.media?.nodes ?? [])
      .filter((m) => m.image?.url)
      .map((m) => ({ url: m.image!.url, alt: m.image!.altText || p.title })),
    options: (p.options ?? []).filter((o) => o.name !== "Title"),
    productVariants,
  };
}

/** Caractéristiques et tableau des tissus par catégorie de prix : la partie
 * « par catégorie de prix » quitte le texte de custom.product_features pour ne
 * pas s'afficher deux fois. */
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

// ——— Démonstration : catalogue fictif, sans appel à Shopify ———

const swatch = (color: string, label: string) =>
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${jeton("--taille-800")}" height="${jeton("--taille-800")}" viewBox="0 0 800 800"><rect width="800" height="800" fill="${color}"/><text x="400" y="420" font-family="Inter,Arial" font-size="44" fill="${jeton("--couleur-ffffff")}" text-anchor="middle">${label}</text></svg>`,
  );


/** Délais fictifs : une fiche sur trois n'en a pas, comme dans Shopify.
 * « Atelier Nord » joue une marque sans délai publié : rien ne s'affiche. */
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
  return {
    id: `gid://shopify/Product/${n}`,
    numericId: String(n),
    title,
    vendor,
    productType,
    status,
    image: swatch(color, title),
    imageAlt: title,
    minPrice: Math.min(...prices),
    maxPrice: Math.max(...prices),
    variants: productVariants.length,
    leadTime: leadTimeLabel(DEMO_LEAD[n % DEMO_LEAD.length], vendor, DEMO_SOURCED),
    sparePart: isSparePart({ title, vendor, productType, tags }),
    stock: DEMO_STOCK.get(n) ?? 0,
    description: `${title} de ${vendor}. Fiche fictive pour la démonstration : dimensions, matières et finitions viennent de Shopify en réel.`,
    ...specsAndCategories(demoSpecs(n)),
    models3d: productModels3d(demoSpecs(n), vendor),
    images: [
      { url: swatch(color, title), alt: title },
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

/** APP_DEMO_CATALOGUE=reel : catalogue réaliste pour les contrôles d'écran. */
const realDemo = (): CatalogProduct[] =>
  DEMO_REEL.map(([n, title, vendor, type, variants]) =>
    demo(n, title, vendor, type, "ACTIVE", DEMO_COLORS[n % DEMO_COLORS.length], variants.map(([t, sku, euros]) => [t, Math.round(euros * 100), sku])),
  );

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

/** Fiches fictives du rayon, avant les filtres de marque, famille et recherche. */
function demoMatches(filters: CatalogFilters, rules: BrandRule[]) {
  const q = (filters.q || "").toLowerCase().trim();
  const types = chosenTypes(filters);
  const pieces = shelfOf(filters.rayon) === "pieces";
  return demoProducts
      .filter((p) => isVisible(p, rules))
      .filter((p) => p.sparePart === pieces)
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
      // (qui cherche aussi dans les références).
      .filter((p) => {
        const text = `${p.title} ${p.vendor} ${p.productType} ${p.productVariants.map((v) => v.sku).join(" ")}`.toLowerCase();
        return q.split(/\s+/).filter(Boolean).every((w) => text.includes(w));
      });
}

function demoList(filters: CatalogFilters & { after?: string }, rules: BrandRule[]) {
  const q = (filters.q || "").toLowerCase().trim();
  const all = demoMatches(filters, rules)
      .map(({ description: _d, images: _i, options: _o, specs: _s, models3d: _m, priceCategories: _pc, productVariants, ...c }) => {
        const { variant, exact } = searchedVariant(productVariants, q);
        return listedCard(c, variant, exact);
      });
  const start = Number(filters.after) || 0,
    end = start + CATALOG_PAGE;
  return {
    items: all.slice(start, end),
    // SAFETY: le curseur suivant est une chaîne, ou null en fin de liste.
    next: end < all.length ? String(end) : (null as string | null),
  };
}

export type BrandCover = { image: string; imageAlt: string; count: number };
const brandCoversSchema = z.record(
  z.string(),
  z.object({ image: z.string(), imageAlt: z.string(), count: z.number() }),
) satisfies z.ZodType<Record<string, BrandCover>>;

/** Liste des marques gardée en base par `cached`. */
export const vendorListSchema = z.array(z.string());

/** Photo et nombre de fiches visibles de chaque marque, pour la page « Marques ».
 * Une requête Shopify par groupe de 20 marques, gardée une heure. */
export async function brandCovers(
  admin: Admin | null,
  vendors: string[],
): Promise<Record<string, BrandCover>> {
  const rules = await brandRules();
  if (!admin) {
    const out: Record<string, BrandCover> = {};
    for (const v of vendors) {
      const list = demoProducts.filter((p) => p.vendor === v && isVisible(p, rules));
      out[v] = { image: list[0]?.image || "", imageAlt: list[0]?.title || v, count: list.length };
    }
    return out;
  }
  // Une requête de 40 recherches par tranche de 20 marques : la page attendait
  // 2 à 8 s, tranches lues l'une après l'autre et cache perdu à chaque instance.
  // Les tranches partent ensemble et le résultat est gardé en base pour toutes
  // les instances : périmé après une heure, il est servi tout de suite et relu
  // en arrière-plan (14/12/2026).
  const chunks: { vendors: string[]; query: string }[] = [];
  for (let i = 0; i < vendors.length; i += 20) {
    const chunk = vendors.slice(i, i + 20);
    const parts = chunk.map((v, j) => {
      const q = JSON.stringify(catalogQuery(rules, { vendors: [v] }));
      return `p${j}: products(first: 1, query: ${q}, sortKey: UPDATED_AT, reverse: true) {
            nodes { title featuredMedia { preview { image { url(transform: { maxWidth: 640 }) altText } } } }
          }
          c${j}: productsCount(query: ${q}) { count }`;
    });
    chunks.push({ vendors: chunk, query: `query BrandCovers { ${parts.join("\n")} }` });
  }
  // La clé suit les recherches elles-mêmes : une marque masquée ou ajoutée en
  // donne une autre.
  const key = `brand-covers:${createHash("sha256")
    .update(chunks.map((c) => c.query).join("\n"))
    .digest("hex")
    .slice(0, 32)}`;
  type Res = Record<
    string,
    { nodes: { title: string; featuredMedia: RawCard["featuredMedia"] }[] } | { count: number }
  >;
  return cached(key, 3600000, brandCoversSchema, async () => {
    const out: Record<string, BrandCover> = {};
    const results = await Promise.all(chunks.map((c) => gql<Res>(admin, c.query)));
    chunks.forEach(({ vendors: chunk }, k) => {
      const data = results[k];
      chunk.forEach((v, j) => {
        // SAFETY: alias p<j> de la requête GraphQL construite juste au-dessus.
        const first = (data[`p${j}`] as { nodes?: { title: string; featuredMedia: RawCard["featuredMedia"] }[] })
          ?.nodes?.[0];
        const image = first?.featuredMedia?.preview?.image;
        out[v] = {
          image: image?.url || "",
          imageAlt: image?.altText || first?.title || v,
          // SAFETY: alias c<j> de la requête GraphQL construite juste au-dessus.
          count: (data[`c${j}`] as { count?: number })?.count ?? 0,
        };
      });
    });
    return out;
  });
}

/** Ordre alphabétique français : « Élément » se range à E, pas après Z. */
function byName(a: string, b: string) {
  return a.localeCompare(b, "fr", { sensitivity: "base" });
}
