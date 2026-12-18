import { createHash } from "node:crypto";
import { memo } from "./memo.server";
import { gql, shopInfo, type Admin } from "./shopify-api.server";
import { loadLeadRules, sourcedBrands } from "./lead-times.server";
import { catalogIndex, refreshCatalogIndex, type IndexItem } from "./catalog-snapshot.server";
import {
  brandRules,
  card,
  cardFields,
  catalogQuery,
  chosenTypes,
  CATALOG_PAGE,
  demoMatches,
  demoProducts,
  demoThumbnail,
  isVisible,
  listedCard,
  searchedVariant,
  stockedFirst,
  type BrandRule,
  type CatalogFilters,
  type CatalogVariantCard,
  type RawListed,
} from "./catalog.server";
import { CATEGORY_NAMES, universeOfCategory } from "../domain/categories";
import { shelfOf } from "../domain/spare-parts";
import { didYouMean, groupVersions, search, type Grouped } from "../domain/catalog-search";
import { rankBySearch } from "../domain/search-rank";
import { orderCards } from "../domain/catalog-order";
import { leadTimeLabel } from "../domain/lead-time";

export type BrowseCard = CatalogVariantCard & {
  group?: { model: string; count: number; versions: string[] };
};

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
  q?: string,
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

        const { variant, exact } = searchedVariant(productVariants, q);
        out.set(p.id, listedCard({ ...c, image: demoThumbnail(c.image) }, variant, exact));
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
    { ids, variants: enStock || q?.trim() ? 100 : 1 },
  );

  for (const p of data.nodes) {
    if (!p?.variants?.nodes.length) continue;
    const nodes = enStock ? stockedFirst(p.variants.nodes) : p.variants.nodes;
    const stocked = enStock ? nodes.filter((v) => (v.inventoryQuantity ?? 0) > 0).length : 0;
    const { variant, exact } = searchedVariant(nodes, q);
    out.set(p.id, listedCard(card(p, info.taxesIncluded, sourced), variant, exact || stocked === 1));
  }

  return out;
}

export type BrowseFilters = CatalogFilters & {
  vendors: string[];
  panel?: boolean;
  designers?: string[];
  model?: string;
  after?: string;
};

// La recherche Shopify couvre aussi les références et les libellés de
// variantes, absents de l'index. Seuls les identifiants sont nécessaires.
export async function matchingIds(admin: Admin | null, shop: string, rules: BrandRule[], f: BrowseFilters) {
  const criteria = { q: f.q, vendors: f.vendors, rayon: f.rayon, tag: f.tag, enStock: f.enStock };

  if (!admin) return demoMatches(criteria, rules).map((p) => p.id);
  const query = catalogQuery(rules, criteria);

  return memo(`catalog-ids:${shop}:${query}`, 60_000, async () => {
    const ids: string[] = [];
    let after: string | null = null;
    const cursors = new Set<string>();

    for (;;) {
      const data: {
        products: { nodes: { id: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string } };
      } = await gql(admin, `query CatalogSearchIds($query: String!, $after: String) {
        products(first: 250, query: $query, after: $after, sortKey: RELEVANCE) {
          nodes { id }
          pageInfo { hasNextPage endCursor }
        }
      }`, { query, after });

      ids.push(...data.products.nodes.map((p) => p.id));

      if (!data.products.pageInfo.hasNextPage) return ids;
      after = data.products.pageInfo.endCursor;

      if (!after || cursors.has(after)) throw Error("Pagination de la recherche interrompue.");
      cursors.add(after);
    }
  });
}

function onShelf(all: IndexItem[], rules: BrandRule[], filters: BrowseFilters) {
  const pieces = shelfOf(filters.rayon) === "pieces";
  const vendors = new Set(filters.vendors);
  const hidden = new Set(rules.flatMap((r) => r.visible ? [] : [r.vendor]));

  return all.filter((p) => p.sparePart === pieces && !hidden.has(p.vendor) &&
    (!vendors.size || vendors.has(p.vendor)) &&
    (!filters.tag || p.tags.includes(filters.tag)) &&
    (!filters.enStock || p.stock > 0) &&
    (!filters.univers || universeOfCategory(p.category) === filters.univers));
}

function designerList(list: IndexItem[]) {
  return counted(list.map((p) => p.designer)).map((d) => ({ name: d.value, count: d.count }));
}

export async function shelfDesigners(admin: Admin | null, shop: string, filters: BrowseFilters) {
  const [all, rules] = await Promise.all([catalogIndex(admin, shop), brandRules()]);

  return designerList(onShelf(all, rules, filters));
}

function single(p: IndexItem): Grouped<IndexItem> {
  return { lead: p, model: p.title, members: [p], versions: [] };
}

function groupPrice(members: IndexItem[]) {
  const prices = members.flatMap((p) => Number.isFinite(p.minPrice) ? [p.minPrice] : []);

  return prices.length ? Math.min(...prices) : NaN;
}

async function rankCatalog(
  admin: Admin | null, shop: string, filters: BrowseFilters, all: IndexItem[], rules: BrandRule[],
) {
  const shelf = onShelf(all, rules, filters);
  const byBrand = filters.vendors.length > 0;
  const titles = new Map<string, string[]>();

  // Le volet d'un devis ajoute directement une fiche. Un modèle à plusieurs
  // fiches ne peut y proposer que les variantes de la fiche sélectionnée.
  const grouped = byBrand && !filters.panel;
  if (grouped) for (const p of all) {
    if (!filters.vendors.includes(p.vendor)) continue;

    if (!titles.has(p.vendor)) titles.set(p.vendor, []);
    titles.get(p.vendor)!.push(p.title);
  }

  const q = filters.q?.trim();
  const types = chosenTypes(filters);
  const designers = filters.designers || [];
  const inType = (p: IndexItem) => !types.length || types.includes(p.category) || types.includes(p.productType);
  const byDesigner = (p: IndexItem) => !designers.length || designers.includes(p.designer);
  const matches = (p: IndexItem) => inType(p) && byDesigner(p);
  let found = shelf;

  if (q) {
    found = byBrand ? search(shelf, q) : [];

    if (!found.some(matches)) {
      const ids = await matchingIds(admin, shop, rules, filters);
      const byId = new Map(shelf.map((p) => [p.id, p]));
      const hits = [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);

      if (!byBrand || hits.some(matches)) found = rankBySearch(hits, q);
    }
  }

  const hint = q && byBrand && !found.length && !filters.after
    ? didYouMean(q, [...new Set(shelf.flatMap((p) => [p.title, p.productType, p.designer, p.vendor]))])
    : null;

  const groupsOf = (list: IndexItem[]) => grouped ? groupVersions(list, titles) : list.map(single);
  // Une option compte une fois par modèle même si plusieurs versions la portent.
  const values = (list: IndexItem[], key: "category" | "designer") => grouped
    ? groupsOf(list).flatMap((g) => [...new Set(g.members.map((p) => p[key]))])
    : list.map((p) => p[key]);
  const categories = filters.after ? [] : counted(values(found.filter(byDesigner), "category"));
  const categoryCounts = new Map(categories.map((c) => [c.value, c.count]));

  const families = CATEGORY_NAMES.filter((n) => categoryCounts.has(n)).map((n) => ({
    type: n,
    count: categoryCounts.get(n)!,
  }));

  const options = filters.after ? [] : counted(values(found.filter(inType), "designer"))
    .map((d) => ({ name: d.value, count: d.count }));
  let groups = groupsOf(found.filter(matches));
  let model: { title: string; count: number } | null = null;

  if (filters.model && grouped) {
    const g = groups.find((x) => x.model === filters.model);
    groups = g ? g.members.map((m, i) => ({ ...single(m), versions: [g.versions[i]] })) : [];
    model = { title: filters.model, count: groups.length };
  }

  // Un modèle regroupe toutes les finitions de ses versions retenues.
  // Son prix est celui affiché sur la carte (« à partir de »).
  const delivery = filters.sort === "delai" ? await loadLeadRules() : null;

  const ranked = orderCards(groups.map((g) => {
    const p = g.lead;

    const leadTime = delivery && admin
      ? leadTimeLabel(p.leadTime, p.vendor, delivery.sourced, delivery.usual[p.vendor])
      : p.leadTime ?? delivery?.usual[p.vendor] ?? null;

    return {
      group: g, leadTime,
      variants: g.members.length === 1 ? p.variants : g.members.reduce((n, m) => n + m.variants, 0),
      minPrice: g.members.length === 1 ? p.minPrice : groupPrice(g.members),
    };
  }), filters.sort ?? "");

  return {
    ranked,
    total: { models: groups.length, products: groups.reduce((n, g) => n + g.members.length, 0) },
    families, designers: options, model, hint,
  };
}

// Une modification Shopify peut faire passer un produit de la page suivante
// à la première. Vérifier l'ordre déjà parcouru avant de reprendre à l'offset.
function cursor(ranked: Awaited<ReturnType<typeof rankCatalog>>["ranked"], end: number) {
  const prefix = ranked.slice(0, end).map(({ group, minPrice, variants }) => [group.lead.id, minPrice, variants]);
  const digest = createHash("sha256").update(JSON.stringify(prefix)).digest("base64url").slice(0, 16);

  return `${end}.${digest}`;
}

export async function browseCatalog(admin: Admin | null, shop: string, filters: BrowseFilters) {
  const [all, rules] = await Promise.all([catalogIndex(admin, shop), brandRules()]);
  let result = await rankCatalog(admin, shop, filters, all, rules);
  const after = filters.after ?? "";
  const start = Number(after.split(".")[0]);
  const canResume = () => !after || (Number.isSafeInteger(start) && start >= 0 &&
    start <= result.ranked.length && (after === String(start) || after === cursor(result.ranked, start)));
  let restart = !canResume();
  let end = restart ? 0 : start;
  let refreshed = false;
  const items: BrowseCard[] = [];

  // Une page entière peut avoir été retirée de la vente ou du stock.
  // Une grille vide n'a pas de bouton pour demander la page suivante.
  while (end < result.ranked.length && !items.length) {
    const page = result.ranked.slice(end, end + CATALOG_PAGE);
    const cards = await cardsFor(admin, page.map(({ group }) => group.lead.id), !!filters.enStock, filters.q);

    const changed = ({ group: { lead } }: (typeof page)[number]) => {
      const current = cards.get(lead.id);

      if (!current) return false;

      if (filters.sort?.startsWith("prix-")) return !Object.is(current.minPrice, lead.minPrice);

      return filters.sort === "finitions" && current.variants !== lead.variants;
    };

    // Si Shopify a modifié un prix ou des finitions depuis le dernier relevé,
    // reclasser l'ensemble une seule fois avec les modifications récentes.
    if (admin && !refreshed && page.some(changed)) {
      refreshed = true;
      const updated = await refreshCatalogIndex(admin, shop).catch(() => null);

      if (updated) {
        result = await rankCatalog(admin, shop, filters, updated, rules);
        restart = !canResume();
        end = restart ? 0 : start;
        continue;
      }
    }

    end += page.length;

    for (const { group: g, minPrice, variants } of page) {
      const c = cards.get(g.lead.id);

      if (!c || !isVisible(c, rules) || c.vendor !== g.lead.vendor ||
          c.sparePart !== g.lead.sparePart || (filters.enStock && (c.stock ?? 0) <= 0)) continue;

      if (g.members.length > 1) {
        items.push({
          ...c, title: g.model, minPrice, variants,
          maxPrice: Math.max(c.maxPrice, ...g.members.flatMap((m) => Number.isFinite(m.minPrice) ? [m.minPrice] : [])),
          group: { model: g.model, count: g.members.length, versions: g.versions },
        });
      } else if (filters.model && g.versions[0]) {
        items.push({
          ...c, variantTitle: c.variantTitle ? `${g.versions[0]} · ${c.variantTitle}` : g.versions[0],
        });
      } else {
        items.push(c);
      }
    }
  }

  const { ranked, ...extras } = result;

  return { ...extras, items, restart, next: end < ranked.length ? cursor(ranked, end) : null };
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
