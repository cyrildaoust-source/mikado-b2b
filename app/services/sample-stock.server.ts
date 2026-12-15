import { z } from "zod";
import db from "../db.server";
import { HAY, hayProposals } from "../domain/hay-samples";
import { brandData } from "./brand-data.server";
import { audit } from "./audit-log.server";
import { memo } from "./memo.server";
import { cached, recache } from "./read-cache.server";
import { gql, type Admin } from "./shopify-api.server";
import { catalogCounts, demoProducts } from "./catalog.server";
import {
  KVADRAT,
  KVADRAT_COLLECTIONS,
  norm,
  PRIORITY_VENDORS,
  STOCK_KINDS,
  kvadratProposals,
  proposalsOf,
  stockKey,
  thumbsOf,
  type CatalogLike,
  type ThumbProduct,
  type Proposal,
  type StockInput,
} from "../domain/sample-stock";

const thumbEntriesSchema = z.array(z.tuple([z.string(), z.string()]));
const proposalsSchema = z.array(
  z.object({ model: z.string(), finish: z.string(), group: z.string(), kind: z.enum(STOCK_KINDS) }),
) satisfies z.ZodType<Proposal[]>;

/**
 * Échantillons en main (11/12/2026). Mikado Deco coche, marque par marque, ce
 * qu'il a au magasin ; la liste à cocher vient des fiches Shopify, lues sans
 * rien y écrire. Les architectes voient le résultat.
 */

const PAGES = 15; // 1 500 fiches par marque au plus

const quoted = (v: string) => '"' + v.replace(/[\\"]/g, "\\$&") + '"';

/** Fiches d'une marque (titre, type, options), toutes, gardées dix minutes. */
async function vendorProducts(admin: Admin | null, vendor: string): Promise<CatalogLike[]> {
  if (!admin)
    return demoProducts
      .filter((p) => p.vendor === vendor)
      .map((p) => ({ title: p.title, productType: p.productType, options: p.options }));
  return productsMatching(admin, `sample-stock:${vendor}`, `vendor:${quoted(vendor)} AND -status:archived`);
}

/** Fiches d'une recherche Shopify, 1 500 au plus, gardées dix minutes. */
function productsMatching(admin: Admin, key: string, query: string): Promise<CatalogLike[]> {
  return memo(key, 600000, async () => {
    const out: CatalogLike[] = [];
    let after: string | null = null;
    for (let page = 0; page < PAGES; page++) {
      const data: {
        products: {
          nodes: CatalogLike[];
          pageInfo: { hasNextPage: boolean; endCursor: string };
        };
      } = await gql(
        admin,
        `query SampleStockProducts($query: String!, $after: String) {
          products(first: 100, after: $after, query: $query, sortKey: TITLE) {
            nodes { title productType options { name values } }
            pageInfo { hasNextPage endCursor }
          }
        }`,
        { query, after },
      );
      out.push(...data.products.nodes);
      if (!data.products.pageInfo.hasNextPage) break;
      after = data.products.pageInfo.endCursor;
    }
    return out;
  });
}

type ThumbNode = {
  title: string;
  productType: string;
  options: { name: string; values: string[] }[];
  featuredMedia: { preview: { image: { url: string } | null } | null } | null;
  variants: {
    nodes: {
      selectedOptions: { name: string; value: string }[];
      media: { nodes: { preview: { image: { url: string } | null } | null }[] };
    }[];
  };
};

/**
 * Photos d'un tissu ou d'un tapis par couleur (13/12/2026), lues sur les
 * fiches du modèle et gardées une heure. Rien n'est écrit sur Shopify.
 */
export function stockThumbs(admin: Admin | null, vendor: string, model: string): Promise<Map<string, string>> {
  if (!admin) return Promise.resolve(new Map());
  const entries = cached(`samples:thumbs:${vendor}|${model.toLowerCase()}`, 6 * 3600000, thumbEntriesSchema, async () => {
    const data: { products: { nodes: ThumbNode[] } } = await gql(
      admin,
      `query SampleStockThumbs($query: String!) {
        products(first: 5, query: $query) {
          nodes {
            title productType options { name values }
            featuredMedia { preview { image { url } } }
            variants(first: 30) {
              nodes { selectedOptions { name value } media(first: 1) { nodes { preview { image { url } } } } }
            }
          }
        }
      }`,
      { query: `vendor:${quoted(vendor)} AND ${quoted(model)} AND -status:archived` },
    );
    const products: ThumbProduct[] = data.products.nodes.map((p) => ({
      title: p.title,
      productType: p.productType,
      options: p.options,
      image: p.featuredMedia?.preview?.image?.url ?? "",
      variants: p.variants.nodes.map((v) => ({
        options: v.selectedOptions,
        image: v.media.nodes[0]?.preview?.image?.url ?? "",
      })),
    }));
    return [...thumbsOf(products, vendor, model)];
  });
  return entries.then((e) => new Map(e));
}

export async function vendorProposals(admin: Admin | null, vendor: string): Promise<Proposal[]> {
  if (norm(vendor) === norm(HAY)) return hayProposals((await brandData()).haySamples);
  // Liste gardée en base, pour toutes les instances : la relire demande
  // jusqu'à quinze pages de fiches Shopify (6 à 12 s). Périmée après une heure,
  // elle est encore servie tout de suite et relue en arrière-plan.
  return admin ? cached(proposalsKey(vendor), 3600000, proposalsSchema, () => readProposals(admin, vendor)) : readProposals(admin, vendor);
}

const proposalsKey = (vendor: string) => `samples:proposals:${vendor}`;

async function readProposals(admin: Admin | null, vendor: string) {
  return vendor === KVADRAT
    ? kvadratProposals(await kvadratProducts(admin))
    : proposalsOf(await vendorProducts(admin, vendor), vendor);
}

/**
 * Préchauffage (13/12/2026, Cyril : la page doit être « super rapide »). Les
 * listes des marques prioritaires et des marques déjà cochées sont lues
 * d'avance : à l'ouverture de la page Échantillons, sans attendre (`force`
 * faux), et chaque nuit par la tâche planifiée, relues de force (`force`
 * vrai). Une marque à la fois, pour ménager Shopify.
 */
export async function warmSamples(admin: Admin, force = false) {
  const held = await db.sampleStock.groupBy({ by: ["vendor"] }).catch(() => []);
  const vendors = [...new Set([...PRIORITY_VENDORS, KVADRAT, ...held.map((r) => r.vendor)])].filter(
    (v) => norm(v) !== norm(HAY),
  );
  let done = 0;
  for (const vendor of vendors) {
    try {
      if (force) await recache(proposalsKey(vendor), () => readProposals(admin, vendor));
      else await vendorProposals(admin, vendor);
      done++;
    } catch (e) {
      console.warn("[échantillons] préchauffage", vendor, e instanceof Error ? e.message.slice(0, 200) : e);
    }
  }
  return done;
}

/** Fiches de toutes marques qui proposent un tissu Kvadrat, gardées dix minutes. */
async function kvadratProducts(admin: Admin | null): Promise<CatalogLike[]> {
  if (!admin)
    return demoProducts.map((p) => ({ title: p.title, productType: p.productType, options: p.options }));
  const names = ["Kvadrat", ...KVADRAT_COLLECTIONS.filter((c) => !/\s/.test(c))];
  return productsMatching(admin, "sample-stock:kvadrat", `(${names.join(" OR ")}) AND -status:archived`);
}

export function listStock(vendor?: string) {
  return db.sampleStock.findMany({
    where: vendor ? { vendor } : {},
    orderBy: [{ vendor: "asc" }, { group: "asc" }, { model: "asc" }, { finish: "asc" }],
    take: 5000,
  });
}

/** Nombre d'échantillons en main par marque. */
export async function stockCounts() {
  const rows = await db.sampleStock.groupBy({ by: ["vendor"], _count: { _all: true } });
  return new Map(rows.map((r) => [r.vendor, r._count._all]));
}

/**
 * Enregistre la liste cochée d'une marque : les lignes cochées entrent, celles
 * de la liste décochées sortent. Les lignes ajoutées à la main hors de la
 * liste ne bougent pas.
 */
export async function saveChecked(vendor: string, shown: Proposal[], checked: Proposal[]) {
  const shownKeys = new Set(shown.map((p) => stockKey(p.model, p.finish)));
  const wanted = checked.filter((p) => shownKeys.has(stockKey(p.model, p.finish)));
  const wantedKeys = new Set(wanted.map((p) => stockKey(p.model, p.finish)));
  const current = await db.sampleStock.findMany({ where: { vendor }, select: { id: true, key: true } });
  const have = new Set(current.map((r) => r.key));
  const drop = current.filter((r) => shownKeys.has(r.key) && !wantedKeys.has(r.key)).map((r) => r.id);
  const add = wanted.filter((p) => !have.has(stockKey(p.model, p.finish)));
  await db.$transaction([
    db.sampleStock.deleteMany({ where: { id: { in: drop } } }),
    db.sampleStock.createMany({
      data: add.map((p) => ({
        vendor,
        model: p.model,
        finish: p.finish,
        kind: p.kind,
        group: p.group,
        key: stockKey(p.model, p.finish),
      })),
      skipDuplicates: true,
    }),
  ]);
  await audit({ kind: "samples.stock", detail: { vendor, added: add.length, removed: drop.length } });
  return { added: add.length, removed: drop.length };
}

export async function addStock(input: StockInput) {
  const key = stockKey(input.model, input.finish);
  await db.sampleStock.upsert({
    where: { vendor_key: { vendor: input.vendor, key } },
    create: { ...input, key },
    update: { kind: input.kind, group: input.group, reference: input.reference, note: input.note },
  });
  await audit({ kind: "samples.stock.add", detail: { vendor: input.vendor } });
}

export async function removeStock(id: number) {
  await db.sampleStock.deleteMany({ where: { id } });
  await audit({ kind: "samples.stock.remove", ref: id });
}

/** Échantillons au magasin de la marque d'une fiche ; le tri fin se fait par finition. */
export async function stockForProduct(product: { vendor: string }) {
  return db.sampleStock
    .findMany({
      // Les tissus Kvadrat valent sur les fiches de toutes les marques.
      where: { vendor: { in: [product.vendor, KVADRAT] } },
      select: { vendor: true, model: true, finish: true, kind: true },
      take: 5000,
    })
    .catch(() => []);
}

/**
 * Remise à zéro du 13/12/2026. Le 12/12, toutes les cartes de tissu Vitra et
 * tous les échantillons Fermob avaient été cochés d'office. Cyril, le 13/12 à
 * 16 h 50 : « pars du principe que je n'en ai aucun », il encode lui-même ce
 * qu'il a. Les coches d'avant sa demande s'effacent une seule fois ; la liste
 * effacée reste dans le journal (samples.stock.reset) pour la remettre au
 * besoin. Ce qu'il coche ensuite ne bouge plus.
 */
const RESET_BEFORE = new Date("2026-12-13T15:50:07Z");

let resetDone = false;

export async function resetOnce() {
  if (resetDone) return;
  const done = await db.auditLog.findFirst({ where: { kind: "samples.stock.reset" }, select: { id: true } });
  if (done) {
    resetDone = true;
    return;
  }
  const rows = await db.sampleStock.findMany({
    where: { createdAt: { lt: RESET_BEFORE } },
    select: { id: true, vendor: true, model: true, finish: true, kind: true, group: true, reference: true, note: true },
  });
  await db.sampleStock.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await audit({
    kind: "samples.stock.reset",
    detail: { removed: rows.length, rows: JSON.stringify(rows.map(({ id: _id, ...r }) => r)) },
  });
  resetDone = true;
}

/**
 * Refonte du 13/12/2026 (Cyril : « je ne comprends rien à comment ajouter »).
 * Un clic ajoute ou retire : plus de liste à cocher puis enregistrer. Seules
 * les lignes que la liste de la marque propose entrent.
 */
export async function holdMany(vendor: string, shown: Proposal[], items: Proposal[]) {
  const shownKeys = new Set(shown.map((p) => stockKey(p.model, p.finish)));
  const add = items.filter((p) => shownKeys.has(stockKey(p.model, p.finish)));
  if (!add.length) return 0;
  const r = await db.sampleStock.createMany({
    data: add.map((p) => ({
      vendor,
      model: p.model,
      finish: p.finish,
      kind: p.kind,
      group: p.group,
      key: stockKey(p.model, p.finish),
    })),
    skipDuplicates: true,
  });
  await audit({ kind: "samples.stock", detail: { vendor, added: r.count, removed: 0 } });
  return r.count;
}

export async function releaseMany(vendor: string, items: Proposal[]) {
  const keys = [...new Set(items.map((p) => stockKey(p.model, p.finish)))];
  if (!keys.length) return 0;
  const r = await db.sampleStock.deleteMany({ where: { vendor, key: { in: keys } } });
  await audit({ kind: "samples.stock", detail: { vendor, added: 0, removed: r.count } });
  return r.count;
}

const COUNT_FRESH = 6 * 3600000;
const countKey = (q: string) => `samples:products:${norm(q)}`;

/**
 * Produits du catalogue par échantillon (14/12/2026), pour le lien « Voir les
 * produits ». Lus quand une famille s'ouvre, jamais au chargement de la page,
 * et gardés six heures en base pour toutes les instances.
 */
export async function sampleProductCounts(admin: Admin | null, queries: string[]): Promise<Record<string, number>> {
  const wanted = [...new Set(queries.flatMap((q) => q.trim() || []))];
  if (!admin) return catalogCounts(null, wanted);
  const out: Record<string, number> = {};
  const rows = await db.readCache
    .findMany({ where: { key: { in: wanted.map(countKey) } } })
    .catch(() => new Array<{ key: string; value: string; at: Date }>());
  const known = new Map(rows.map((r) => [r.key, r]));
  const missing: string[] = [];
  for (const q of wanted) {
    const row = known.get(countKey(q));
    const n = row && Date.now() - row.at.getTime() < COUNT_FRESH ? Number(row.value) : NaN;
    if (Number.isFinite(n)) out[q] = n;
    else missing.push(q);
  }
  if (missing.length) {
    const fresh = await catalogCounts(admin, missing);
    Object.assign(out, fresh);
    await Promise.all(
      Object.entries(fresh).map(([q, n]) =>
        db.readCache.upsert({
          where: { key: countKey(q) },
          create: { key: countKey(q), value: String(n) },
          update: { value: String(n), at: new Date() },
        }),
      ),
    ).catch((e) => console.warn("[échantillons] produits", e instanceof Error ? e.message.slice(0, 200) : e));
  }
  return out;
}
