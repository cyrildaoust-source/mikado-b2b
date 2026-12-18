import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { browseCatalog, shelfDesigners } from "../../app/services/catalog-index.server";
import { catalogIndex, refreshCatalogIndex } from "../../app/services/catalog-snapshot.server";
import { CATALOG_PAGE } from "../../app/services/catalog.server";
import type { Admin } from "../../app/services/shopify-api.server";

process.env.APP_DEMO_MODE = "true";

function product(i: number) {
  const price = { amount: String(i) };
  const tags: string[] = [];

  return {
    id: `gid://shopify/Product/${i}`, title: `Chaise ${String(i).padStart(5, "0")}`,
    vendor: "Atelier test", productType: "Chaise", status: "ACTIVE",
    tags, totalInventory: i % 2, featuredMedia: null,
    priceRangeV2: { minVariantPrice: price, maxVariantPrice: price },
    variantsCount: { count: 1 }, designer: null, mikadoDesigner: { value: "Studio A" },
    variants: { nodes: [{ id: `gid://shopify/ProductVariant/${i}`, title: "Bleu", sku: `REF-${i}` }] },
  };
}

function shopify(products: ReturnType<typeof product>[]) {
  const batches: string[] = [];
  const cards: string[][] = [];

  const admin: Admin = {
    async graphql(query, options) {
      const vars = options?.variables;

      if (query.includes("query Shop ")) return Response.json({ data: { shop: { taxesIncluded: false } } });

      if (query.includes("query CatalogIndex")) {
        assert.doesNotMatch(query, /featuredMedia|variants\(/);
        const filter = String(vars?.query);
        batches.push(filter);
        const last = Number(filter.match(/id:>(\d+)/)?.[1]);
        const remaining = products.filter((p) => Number(p.id.split("/").pop()) > last);

        return Response.json({ data: { products: {
          nodes: remaining.slice(0, 200), pageInfo: { hasNextPage: remaining.length > 200 },
        } } });
      }

      if (query.includes("query CatalogSearchIds")) {
        return Response.json({ data: { products: { nodes: products.map(({ id }) => ({ id })), pageInfo: { hasNextPage: false } } } });
      }

      assert.match(query, /query Cards/);
      assert.ok(Array.isArray(vars?.ids));
      const ids = vars.ids.map(String);
      cards.push(ids);

      // Shopify peut rendre les fiches dans un autre ordre.
      return Response.json({ data: { nodes: products.filter((p) => ids.includes(p.id)) } });
    },
  };

  return { admin, batches, cards };
}

test("un seul index au-delà de 3 000 fiches, quatre tris globaux, seules les cartes de la page sont chargées", async () => {
  const rows = Array.from({ length: 3005 }, (_, i) => product(i + 1));
  rows[3000].variantsCount.count = 42;
  rows[3000].mikadoDesigner.value = "Studio B";
  rows[3001].vendor = "Express test";
  rows[3002].tags = ["piece-de-rechange"];
  rows[3003].vendor = "Masquée test";
  rows[3004].status = "ARCHIVED";
  const { admin, batches, cards } = shopify(rows);
  const shop = "tri.test";
  await db.brandSetting.createMany({ data: [
    { vendor: "Masquée test", visible: false }, { vendor: "Express test", leadTime: "2 jours" },
  ] });
  const first = await browseCatalog(admin, shop, { vendors: [], sort: "prix-desc" });
  assert.equal(first.items.length, CATALOG_PAGE);
  assert.equal(first.items[0].numericId, "3002");
  assert.equal(first.total.products, 3002);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].length, CATALOG_PAGE);
  const second = await browseCatalog(admin, shop, { vendors: [], sort: "prix-desc", after: first.next! });
  assert.equal(second.items[0].minPrice, first.items.at(-1)!.minPrice - 100);
  assert.equal(new Set([...first.items, ...second.items].map((p) => p.id)).size, 2 * CATALOG_PAGE);
  const asc = await browseCatalog(admin, shop, { vendors: [], sort: "prix-asc" });
  assert.equal(asc.items[0].numericId, "1");
  const lead = await browseCatalog(admin, shop, { vendors: [], sort: "delai" });
  assert.equal(lead.items[0].numericId, "3002");
  const finishes = await browseCatalog(admin, shop, { vendors: ["Atelier test"], sort: "finitions" });
  assert.equal(finishes.items[0].numericId, "3001");
  assert.equal(finishes.items[0].variants, 42);
  assert.deepEqual(await shelfDesigners(admin, shop, { vendors: [] }), [
    { name: "Studio A", count: 3001 }, { name: "Studio B", count: 1 },
  ]);
  const designer = { designers: ["Studio B"], types: ["Chaises"], enStock: true };

  for (const vendors of [[], ["Atelier test"]]) {
    const found = await browseCatalog(admin, shop, { vendors, ...designer, sort: "prix-desc" });
    assert.deepEqual(found.items.map((p) => p.numericId), ["3001"]);
  }

  assert.equal(batches.length, 16);
  assert.ok(cards.every((ids) => ids.length <= CATALOG_PAGE));
});

test("une recherche de référence conserve le designer et la variante exacte", async () => {
  const p = product(2);
  p.variantsCount.count = 2;
  p.mikadoDesigner.value = "Studio B";
  const { admin } = shopify([product(1), p]);

  const result = await browseCatalog(admin, "sku.test", {
    vendors: ["Atelier test"], designers: ["Studio B"], q: "REF-2", sort: "finitions",
  });

  assert.deepEqual(result.items.map((c) => c.variantTitle), ["Bleu"]);
});

test("un modèle est classé sur le prix de départ et les finitions de toutes ses versions", async () => {
  const rows = Array.from({ length: 9 }, (_, i) => product(i + 1));

  for (const [i, p] of rows.slice(0, 8).entries()) {
    p.title = `Chaise ${["Alpha", "Beta", "Gamma", "Delta"][i % 4]} ${i < 4 ? "Cento" : "Credo"}`;
    p.variantsCount.count = i === 4 ? 5 : 1;
  }

  rows[8].variantsCount.count = 5;
  const { admin } = shopify(rows);
  const filters = { vendors: ["Atelier test"] };
  const page = await browseCatalog(admin, "model.test", { ...filters, sort: "finitions" });
  assert.equal(page.items[0].title, "Chaise Alpha");
  assert.equal(page.items[0].variants, 6);
  assert.equal(page.items[0].minPrice, 100);
  const model = await browseCatalog(admin, "model.test", { ...filters, model: "Chaise Alpha", sort: "prix-desc" });
  assert.deepEqual(model.items.map((c) => c.minPrice), [500, 100]);
});

test("actualisation partielle, retrait des archives et conservation du dernier index complet en cas de panne", async () => {
  const shop = "actualisation.test";
  await refreshCatalogIndex(shopify([product(1), product(2)]).admin, shop);
  const diff = shopify([{ ...product(2), status: "ARCHIVED" }, product(3)]);
  await refreshCatalogIndex(diff.admin, shop);
  assert.match(diff.batches[0], /updated_at:/);
  const broken: Admin = { graphql: async () => { throw Error("Panne"); } };
  await assert.rejects(refreshCatalogIndex(broken, shop), /Panne/);
  const kept = await catalogIndex(broken, shop);
  assert.deepEqual(kept.map((p) => p.id), [product(1).id, product(3).id]);
});

test("si le prix change après indexation, le premier résultat est recalculé avant l’envoi", async () => {
  const rows = [product(1), product(2)];
  const { admin, batches } = shopify(rows);
  await catalogIndex(admin, "prix.test");
  rows[0].priceRangeV2.minVariantPrice.amount = "200";
  const page = await browseCatalog(admin, "prix.test", { vendors: [], sort: "prix-desc" });
  assert.deepEqual(page.items.map((p) => p.numericId), ["1", "2"]);
  assert.equal(batches.length, 2);
  assert.match(batches[1], /updated_at:/);
});

test("une première page épuisée ne masque pas les produits en stock de la suivante", async () => {
  const rows = Array.from({ length: CATALOG_PAGE + 1 }, (_, i) => ({ ...product(i + 1), totalInventory: 1 }));
  const { admin } = shopify(rows);
  await catalogIndex(admin, "stock.test");

  for (const p of rows.slice(0, CATALOG_PAGE)) p.totalInventory = -1;
  const page = await browseCatalog(admin, "stock.test", { vendors: [], enStock: true, sort: "prix-asc" });
  assert.deepEqual(page.items.map((p) => p.numericId), [String(CATALOG_PAGE + 1)]);
  assert.equal(page.next, null);
});
