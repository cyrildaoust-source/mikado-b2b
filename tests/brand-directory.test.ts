import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import scenes from "../app/data/brand-scenes.json";
import { brandScene, listedBrands } from "../app/domain/brand-directory";
import { readVendors } from "../app/services/catalog.server";

test("marques : une ambiance locale par marque, jamais une variante ou un logo par défaut", () => {
  for (const slug of Object.keys(scenes)) {
    const src = brandScene(slug);
    assert.equal(src, `/ambiances/${slug}.webp`);
    const bytes = readFileSync("public" + src);
    assert.equal(bytes.subarray(8, 12).toString(), "WEBP");
  }
  assert.equal(brandScene("Carl Hansen & Søn"), "/ambiances/carl-hansen-son.webp");
  assert.equal(brandScene("HARTÔ"), "/ambiances/harto.webp");
  assert.equal(brandScene("Inédite"), null);
});

test("marques : conserver chaque fournisseur et respecter le masquage de l’équipe", () => {
  const suppliers = ["Vitra", "Mikado Deco", "Inédite", "HAY", "Inédite", ""];
  const settings = [{ vendor: "HAY", visible: false }, { vendor: "Archive", visible: true }];
  assert.deepEqual(listedBrands(suppliers, settings, false), ["Inédite", "Vitra"]);
  assert.deepEqual(listedBrands(suppliers, settings, true), ["Archive", "HAY", "Inédite", "Vitra"]);
});

test("marques : lire toutes les pages Shopify sans doublon ni média produit", async () => {
  const first = Array.from({ length: 250 }, (_, n) => "Fournisseur " + n);
  const cursors: unknown[] = [];
  const names = await readVendors({
    async graphql(query, options) {
      assert.match(query, /productVendors\(first: 250, after: \$after\)/);
      assert.doesNotMatch(query, /featuredMedia|products\(/);
      const after = options?.variables?.after;
      cursors.push(after);
      const page = after
        ? { nodes: ["Fournisseur 249", "Vitra", ""], pageInfo: { hasNextPage: false, endCursor: null } }
        : { nodes: first, pageInfo: { hasNextPage: true, endCursor: "suivant" } };
      return Response.json({ data: { productVendors: page } });
    },
  });
  assert.deepEqual(cursors, [null, "suivant"]);
  assert.deepEqual(names, [...first, "Vitra"]);
});

test("marques : signaler une pagination bloquée au lieu d’afficher une liste tronquée", async () => {
  await assert.rejects(readVendors({
    async graphql() {
      return Response.json({ data: { productVendors: { nodes: ["Vitra"], pageInfo: { hasNextPage: true, endCursor: "idem" } } } });
    },
  }), /Pagination des marques/);
});
