import db from "../db.server";
import { audit } from "./audit-log.server";
import { memo } from "./memo.server";
import { gql, type Admin } from "./shopify-api.server";
import { demoProducts } from "./catalog.server";
import {
  modelOf,
  proposalsOf,
  stockKey,
  type CatalogLike,
  type Proposal,
  type StockInput,
} from "../domain/sample-stock";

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
  return memo(`sample-stock:${vendor}`, 600000, async () => {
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
        { query: `vendor:${quoted(vendor)} AND -status:archived`, after },
      );
      out.push(...data.products.nodes);
      if (!data.products.pageInfo.hasNextPage) break;
      after = data.products.pageInfo.endCursor;
    }
    return out;
  });
}

export async function vendorProposals(admin: Admin | null, vendor: string): Promise<Proposal[]> {
  return proposalsOf(await vendorProducts(admin, vendor));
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

/** Échantillons au magasin qui peuvent valoir pour une fiche (marque, modèle). */
export async function stockForProduct(product: { vendor: string; title: string; productType: string }) {
  const model = modelOf(product.title, product.productType);
  return db.sampleStock
    .findMany({
      where: { vendor: product.vendor, model: { in: model ? ["", model] : [""], mode: "insensitive" } },
      select: { vendor: true, model: true, finish: true, kind: true },
      take: 2000,
    })
    .catch(() => []);
}
