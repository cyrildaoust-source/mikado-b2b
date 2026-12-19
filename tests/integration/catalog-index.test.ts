import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { browseCatalog, shelfDesigners } from "../../app/services/catalog-index.server";
import { catalogIndex, refreshCatalogIndex, syncCatalogBatch } from "../../app/services/catalog-snapshot.server";
import { CATALOG_PAGE } from "../../app/services/catalog.server";
import { forgetMemo } from "../../app/services/memo.server";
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

test("le premier import reprend à la fiche suivante et rattrape les changements depuis le début du relevé", async (t) => {
  const shop = "reprise.test";
  const rows = Array.from({ length: 201 }, (_, i) => product(i + 1));
  const { admin, batches } = shopify(rows);
  const start = Date.now();
  let now = start;
  t.mock.method(Date, "now", () => now);
  const first = await syncCatalogBatch(admin, shop, 0);
  assert.equal(first.status, "paused");
  assert.equal(first.pages, 1);
  assert.equal(first.resumed, false);
  assert.equal(await db.readCache.findUnique({ where: { key: `catalogue:v1:${shop}` } }), null);

  now += 10 * 60_000;
  const second = await syncCatalogBatch(admin, shop, 0);
  assert.equal(second.status, "complete");
  assert.equal(second.resumed, true);
  assert.match(batches[1], /id:>200\b/);
  assert.deepEqual((await catalogIndex(admin, shop)).map((item) => item.id), rows.map((row) => row.id));

  const changes = shopify([{ ...product(1), status: "ARCHIVED" }]);
  assert.equal((await syncCatalogBatch(changes.admin, shop, 0)).status, "complete");
  assert.ok(changes.batches[0].includes(`updated_at:>='${new Date(start - 120_000).toISOString()}'`));
  assert.deepEqual((await catalogIndex(admin, shop)).map((item) => item.id), rows.slice(1).map((row) => row.id));
});

test("une panne en cours de reprise conserve les pages reçues et laisse le dernier catalogue complet consultable", async () => {
  const shop = "reprise-panne.test";
  const original = product(999);
  await refreshCatalogIndex(shopify([original]).admin, shop);
  const rows = Array.from({ length: 401 }, (_, i) => product(i + 1));
  const { admin, batches } = shopify(rows);
  assert.equal((await syncCatalogBatch(admin, shop, 0)).status, "paused");
  assert.deepEqual((await catalogIndex(admin, shop)).map((item) => item.id), [original.id]);

  const broken: Admin = {
    async graphql(query, options) {
      if (String(options?.variables?.query).includes("id:>400")) throw Error("Panne Shopify");
      return admin.graphql(query, options);
    },
  };
  await assert.rejects(syncCatalogBatch(broken, shop, 60_000), /Panne Shopify/);
  forgetMemo(`catalogue:v1:${shop}`);
  assert.deepEqual((await catalogIndex(admin, shop)).map((item) => item.id), [original.id]);

  const result = await syncCatalogBatch(admin, shop, 0);
  assert.equal(result.status, "complete");
  assert.equal(result.resumed, true);
  assert.match(batches.at(-1)!, /id:>400\b/);
  assert.deepEqual((await catalogIndex(admin, shop)).map((item) => item.id), [...rows, original].map((row) => row.id));
});

test("deux tâches concurrentes sur une boutique ne lisent la page Shopify qu'une fois", async () => {
  const shop = "occupation.test";
  const { admin, batches } = shopify([product(1)]);
  const simultaneous: Admin = {
    async graphql(query, options) {
      if (query.includes("query CatalogIndex")) {
        const other = await syncCatalogBatch(admin, shop, 0);
        assert.equal(other.status, "busy");
        assert.equal(other.pages, 0);
      }
      return admin.graphql(query, options);
    },
  };
  assert.equal((await syncCatalogBatch(simultaneous, shop, 0)).status, "complete");
  assert.equal(batches.length, 1);
});

test("après expiration du verrou, le retour tardif de l'ancienne tâche ne remplace pas le nouvel index", async (t) => {
  const shop = "reprise-verrou.test";
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const old = shopify([product(1)]);
  const current = shopify([product(2)]);
  const delayed: Admin = {
    async graphql(query, options) {
      if (query.includes("query CatalogIndex")) {
        now += 10 * 60_000;
        assert.equal((await syncCatalogBatch(current.admin, shop, 0)).status, "complete");
      }
      return old.admin.graphql(query, options);
    },
  };
  await assert.rejects(syncCatalogBatch(delayed, shop, 0), /autre instance/);
  assert.deepEqual((await catalogIndex(current.admin, shop)).map((item) => item.id), [product(2).id]);
});

test("un relevé quotidien incomplet n'efface pas les fiches du dernier index valide", async (t) => {
  const shop = "renouvellement.test";
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const initial = shopify([product(999)]);
  await refreshCatalogIndex(initial.admin, shop);
  const key = `catalogue:v1:${shop}`;
  const original = await db.readCache.findUniqueOrThrow({ where: { key } });
  now += 25 * 60 * 60_000;
  const refresh = shopify(Array.from({ length: 201 }, (_, i) => product(i + 1)));
  assert.equal((await syncCatalogBatch(refresh.admin, shop, 0)).status, "paused");
  assert.doesNotMatch(refresh.batches[0], /updated_at:/);
  const incomplete: Admin = {
    async graphql() { return Response.json({ data: { products: { nodes: [], pageInfo: {} } } }); },
  };
  await assert.rejects(syncCatalogBatch(incomplete, shop, 0), /incomplète/);
  assert.deepEqual(await db.readCache.findUnique({ where: { key } }), original);
  assert.equal((await syncCatalogBatch(refresh.admin, shop, 0)).status, "complete");
  const list = await catalogIndex(refresh.admin, shop);
  assert.equal(list.length, 201);
  assert.equal(list.some((item) => item.id === product(999).id), false);
});

test("une pagination qui revient sur le même identifiant ne publie pas un catalogue tronqué", async () => {
  const shop = "pagination-bloquee.test";
  const { admin } = shopify(Array.from({ length: 201 }, (_, i) => product(i + 1)));
  assert.equal((await syncCatalogBatch(admin, shop, 0)).status, "paused");
  const stalled: Admin = {
    async graphql(query, options) {
      if (!query.includes("query CatalogIndex")) return admin.graphql(query, options);
      return Response.json({ data: { products: {
        nodes: [{ ...product(200), status: "ARCHIVED" }], pageInfo: { hasNextPage: true },
      } } });
    },
  };
  await assert.rejects(syncCatalogBatch(stalled, shop, 0), /Pagination/);
  assert.equal(await db.readCache.findUnique({ where: { key: `catalogue:v1:${shop}` } }), null);
  assert.equal((await syncCatalogBatch(admin, shop, 0)).status, "complete");
  assert.equal((await catalogIndex(admin, shop)).length, 201);
});

test("un changement de régime TVA invalide les prix du relevé interrompu", async (t) => {
  const shop = "reprise-tva.test";
  const { admin, batches } = shopify(Array.from({ length: 201 }, (_, i) => product(i + 1)));
  assert.equal((await syncCatalogBatch(admin, shop, 0)).status, "paused");
  forgetMemo("shop");
  t.after(() => forgetMemo("shop"));
  const tvac: Admin = {
    async graphql(query, options) {
      if (query.includes("query Shop ")) return Response.json({ data: { shop: { taxesIncluded: true } } });
      return admin.graphql(query, options);
    },
  };
  const result = await syncCatalogBatch(tvac, shop, 60_000);
  assert.equal(result.status, "complete");
  assert.equal(result.resumed, false);
  assert.match(batches[1], /id:>0\b/);
  const list = await catalogIndex(tvac, shop);
  assert.equal(list.length, 201);
  assert.equal(list[120].minPrice, 10_000);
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
