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

function shopify(products: ReturnType<typeof product>[], searchHits = products) {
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
        return Response.json({ data: { products: { nodes: searchHits.map(({ id }) => ({ id })), pageInfo: { hasNextPage: false } } } });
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

function chairsByFabric() {
  const rows = Array.from({ length: 8 }, (_, i) => product(i + 1));

  for (const [i, p] of rows.entries()) {
    p.title = `Chaise ${["Alpha", "Beta", "Gamma", "Delta"][i % 4]} ${i < 4 ? "Cento" : "Credo"}`;
    p.variantsCount.count = i === 4 ? 5 : 1;
  }

  return rows;
}

test("un modèle est classé sur le prix de départ et les finitions de toutes ses versions", async () => {
  const rows = [...chairsByFabric(), product(9)];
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

test("ouvrir un modèle trouvé par préfixe de référence conserve les versions et le tri", async () => {
  const rows = chairsByFabric();
  rows[0].variants.nodes[0].sku = "MD178-CENTO";
  rows[4].variants.nodes[0].sku = "MD178-CREDO";
  const { admin } = shopify(rows, [rows[0], rows[4]]);
  const shop = "reference-modele.test";
  const filters = { vendors: ["Atelier test"], q: "MD178", sort: "finitions" as const };
  const page = await browseCatalog(admin, shop, filters);
  assert.deepEqual(page.total, { models: 1, products: 2 });
  const group = page.items[0].group;
  assert.ok(group);
  assert.equal(group.model, "Chaise Alpha");
  assert.equal(page.items[0].variants, 6);
  const model = await browseCatalog(admin, shop, { ...filters, model: group.model });
  assert.deepEqual(model.items.map((p) => [p.numericId, p.variants]), [["5", 5], ["1", 1]]);
});

test("les filtres comptent chaque modèle une fois par catégorie et par designer, toutes versions confondues", async () => {
  const rows = chairsByFabric();
  rows[4].mikadoDesigner.value = "Studio B";
  rows[4].productType = "Fauteuil";
  const { admin } = shopify(rows);
  const shop = "facettes-modele.test";
  const filters = { vendors: ["Atelier test"] };
  const page = await browseCatalog(admin, shop, filters);
  assert.deepEqual(page.designers, [{ name: "Studio A", count: 4 }, { name: "Studio B", count: 1 }]);
  assert.deepEqual(page.families, [{ type: "Chaises", count: 4 }, { type: "Fauteuils", count: 1 }]);
  const selected = await browseCatalog(admin, shop, {
    ...filters, designers: ["Studio B"], types: ["Fauteuils"], sort: "finitions",
  });
  assert.deepEqual(selected.items.map((p) => [p.numericId, p.variants]), [["5", 5]]);
});

test("le volet du devis propose chaque version avec ses propres finitions et son propre prix", async () => {
  const rows = chairsByFabric();
  const { admin } = shopify(rows, rows.filter((p) => p.title.includes("Alpha")));
  const page = await browseCatalog(admin, "volet-modele.test", {
    vendors: ["Atelier test"], panel: true, q: "Alpha",
  });
  assert.deepEqual(page.items.map((p) => [p.numericId, p.title, p.variants, p.minPrice]), [
    ["1", "Chaise Alpha Cento", 1, 100],
    ["5", "Chaise Alpha Credo", 5, 500],
  ]);
  assert.ok(page.items.every((p) => !p.group));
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

test("si une fiche de la deuxième page devient la moins chère, la grille reprend sans perte ni doublon", async () => {
  const rows = Array.from({ length: CATALOG_PAGE + 1 }, (_, i) => product(i + 1));
  const { admin } = shopify(rows);
  const shop = "prix-pagination.test";
  const filters = { vendors: [], sort: "prix-asc" as const };
  const first = await browseCatalog(admin, shop, filters);
  assert.ok(first.next);
  assert.equal(first.items.length, CATALOG_PAGE);
  rows[CATALOG_PAGE].priceRangeV2.minVariantPrice.amount = "0";
  const second = await browseCatalog(admin, shop, { ...filters, after: first.next });
  assert.equal(second.restart, true);
  assert.ok(second.next);
  const last = await browseCatalog(admin, shop, { ...filters, after: second.next });
  assert.equal(last.restart, false);
  assert.equal(last.next, null);
  const shown = [...second.items, ...last.items];
  assert.deepEqual(shown.map((p) => p.numericId), [
    String(CATALOG_PAGE + 1), ...first.items.map((p) => p.numericId),
  ]);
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
