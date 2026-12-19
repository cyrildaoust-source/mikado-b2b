import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { discoveryPage, inspirationToSave } from "../../app/services/inspiration-gallery.server";
import { refreshCatalogIndex } from "../../app/services/catalog-snapshot.server";
import type { Admin } from "../../app/services/shopify-api.server";

const source = { kind: "review", reviewed_on: "2026-03-04", review_reference: "Salon", source_url: "https://example.org" };

function product(n: number) {
  const view = (i: number) => ({
    id: `gid://shopify/MediaImage/${n}0${i}`,
    image: {
      url: `https://cdn.shopify.com/s/files/1/${n}-${i}.jpg?v=1`, altText: "Lampe", width: 720, height: 900,
      thumbhash: i === 2 ? "rvcZFQJ2h4+IZ4hnh3iHiEC7CqS7" : null,
    },
  });

  const nodes = [view(1), view(2), view(3)];

  const media = nodes.map(({ id, image }, i) => ({
    media_id: id, image_url: image.url, role: i ? "ambiance" : "packshot", source,
  }));

  return {
    id: `gid://shopify/Product/${n}`, title: "Lampe " + n, vendor: "Studio " + n % 6,
    productType: "Lampe", status: "ACTIVE", variantsCount: { count: 1 }, tags: new Array<string>(),
    roles: { jsonValue: { schema: "mikado.media-roles@1", media } },
    media: { nodes, pageInfo: { hasNextPage: false, endCursor: "" } },
  };
}

function shopify(rows: ReturnType<typeof product>[]) {
  const requests: string[][] = [];

  const admin: Admin = {
    async graphql(query, options) {
      const vars = options?.variables;

      if (query.includes("query Shop ")) return Response.json({ data: { shop: { taxesIncluded: false } } });

      if (query.includes("query CatalogIndex")) {
        assert.match(query, /media_roles/);

        return Response.json({ data: { products: { nodes: rows, pageInfo: { hasNextPage: false } } } });
      }

      if (query.includes("query CatalogSearchIds"))
        return Response.json({ data: { products: { nodes: rows.slice(0, 1), pageInfo: { hasNextPage: false } } } });

      if (query.includes("query InspirationSuite")) {
        assert.equal(vars?.after, "fin");
        const nodes = product(1).media.nodes.slice(1);

        return Response.json({ data: { product: { media: { nodes, pageInfo: { hasNextPage: false } } } } });
      }

      if (query.includes("query SavedInspiration")) return Response.json({ data: { product: rows[0] } });
      assert.match(query, /query InspirationPhotos/);
      assert.match(query, /thumbhash/);
      assert.ok(Array.isArray(vars?.ids));
      const ids = vars.ids.map(String);
      requests.push(ids);

      return Response.json({ data: { nodes: rows.filter((p) => ids.includes(p.id)).reverse() } });
    },
  };

  return { admin, requests };
}

test("à l'ouverture, les deux lots partent en parallèle et le curseur réutilise la seconde lecture", async () => {
  const rows = Array.from({ length: 60 }, (_, i) => product(i + 1));
  const { admin, requests } = shopify(rows);
  const shop = "galerie-anticipation.test";
  const read = admin.graphql;
  let pending = 0;
  let peak = 0;
  admin.graphql = async (query, options) => {
    if (!query.includes("query InspirationPhotos")) return read(query, options);
    pending++;
    peak = Math.max(peak, pending);
    try {
      return await read(query, options);
    } finally {
      pending--;
    }
  };
  const first = await discoveryPage(admin, shop, "", undefined, true);
  assert.equal(peak, 2);
  assert.ok(first.next);
  const next = await discoveryPage(admin, shop, "", first.next);
  assert.equal(requests.length, 2);
  assert.equal(new Set([...first.scenes, ...next.scenes].map((p) => p.imageKey)).size, 48);
  for (const scene of [...first.scenes, ...next.scenes]) {
    assert.match(scene.color ?? "", /^#[0-9a-f]{6}$/);
    assert.ok(scene.views.every((view) => !("color" in view)));
  }
  assert.doesNotMatch(JSON.stringify([first, next]), /data:image|thumbhash|rvcZFQJ2|review_reference|example\.org/);
});

test("les images déjà vues restent identifiables après une actualisation, les suivantes restent accessibles", async () => {
  const rows = Array.from({ length: 60 }, (_, i) => product(i + 1));
  rows[0].roles.jsonValue.media = [];
  rows[1].tags.push("piece-de-rechange");
  rows[2].status = "ARCHIVED";
  const { admin, requests } = shopify(rows);
  const shop = "galerie-ordre.test";
  const first = await discoveryPage(admin, shop, "");
  assert.equal(first.scenes.length, 24);
  assert.equal(new Set(first.scenes.slice(0, 6).map((s) => Number(s.productId) % 6)).size, 6);
  assert.equal(requests.length, 1);
  assert.doesNotMatch(JSON.stringify(first), /review_reference|media_id|packshot|price/);
  assert.ok(first.next);
  const removed = first.scenes[0].productId;
  rows[Number(removed) - 1].status = "ARCHIVED";
  await refreshCatalogIndex(admin, shop);
  const visited = new Set<string>();
  let page = await discoveryPage(admin, shop, "", first.next);
  assert.notEqual(page.next, first.next);

  for (;;) {
    for (const scene of page.scenes) {
      assert.ok(!["1", "2", "3", removed].includes(scene.productId));
      assert.ok(!visited.has(scene.imageKey));
      visited.add(scene.imageKey);
    }

    if (!page.next) break;
    page = await discoveryPage(admin, shop, "", page.next);
  }

  assert.equal(visited.size, 56 * 2);
});

test("une ambiance de la page suivante est consultable et enregistrable, sans accepter le détourage", async () => {
  const first = product(1);
  first.media.nodes = first.media.nodes.slice(0, 1);
  first.media.pageInfo = { hasNextPage: true, endCursor: "fin" };
  const { admin } = shopify([first, product(2)]);
  const page = await discoveryPage(admin, "galerie-suite.test", "Lampe 1");
  assert.equal(page.scenes.length, 2);
  assert.deepEqual(page.scenes.map((p) => p.productId), ["1", "1"]);
  assert.equal(page.scenes[0].views, page.scenes[1].views);
  const image = page.scenes[1];
  assert.equal(image.views.length, 2);
  assert.equal(image.height, 900);
  assert.equal((await inspirationToSave(admin, "1", image.imageKey, false))?.image, image.image);
  const cover = first.media.nodes[0].image.url;
  const key = createHash("sha256").update(cover).digest("hex");
  assert.equal(await inspirationToSave(admin, "1", key, false), undefined);
  assert.equal((await inspirationToSave(admin, "1", key, true))?.image, cover);
});

test("un lot périmé n'interrompt pas la découverte et les copies du même média sont écartées", async () => {
  const rows = Array.from({ length: 25 }, (_, i) => product(i + 1));
  const { admin } = shopify(rows);
  const shop = "galerie-version.test";
  const order = await discoveryPage(admin, "galerie-temoin.test", "");

  for (const scene of order.scenes) rows[Number(scene.productId) - 1].media.nodes = [];
  const valid = rows.find((p) => p.media.nodes.length)!;
  const url = valid.media.nodes[1].image.url.replace(".jpg", "_aaaa0000-1111-2222-3333-0123456789ab.jpg");
  valid.media.nodes[2].image.url = url;
  valid.roles.jsonValue.media[2].image_url = url;
  const found = await discoveryPage(admin, shop, "");
  assert.equal(found.scenes.length, 1);
  assert.equal(found.scenes[0].views.length, 1);
  assert.equal(found.scenes[0].productId, valid.id.split("/").pop());
});

test("deux réimportations d'une même photo ne se répètent pas et la provenance reste privée", async () => {
  const rows = [product(1), product(2)];

  for (const p of rows) {
    p.roles.jsonValue.media[1].source = { ...source, source_url: "https://cdn.shopify.com/s/files/panda.jpg?v=2" };
  }

  const { admin } = shopify(rows);
  const page = await discoveryPage(admin, "galerie-sources.test", "");
  assert.equal(page.scenes.length, 3);
  assert.doesNotMatch(JSON.stringify(page), /panda|example\.org|review_reference/);
});
