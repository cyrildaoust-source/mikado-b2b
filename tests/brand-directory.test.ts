import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import logos from "../app/data/brand-logos.json";
import { defaultBrandLogo, listedBrands } from "../app/domain/brand-directory";
import { readVendors } from "../app/services/catalog.server";

test("marques : tous les noms connus ont leur PNG et les nouvelles marques gardent leur nom", () => {
  for (const [name, slug] of Object.entries(logos)) {
    const path = defaultBrandLogo(name);
    assert.equal(path, `/marques/${slug}.png`, name);
    const bytes = readFileSync("public" + path);
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", name);
    assert.ok(bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0);
  }
  assert.equal(defaultBrandLogo("Carl Hansen & Son"), "/marques/carl-hansen-son.png");
  assert.equal(defaultBrandLogo("  HARTO"), "/marques/harto.png");
  assert.equal(defaultBrandLogo("Marque inconnue"), null);
});

test("marques : ni la présence du logo ni les ressources ne déterminent les droits du catalogue", () => {
  const suppliers = ["Vitra", "Mikado Deco", "Inédite", "HAY", "Inédite", ""];
  const settings = [{ vendor: "HAY", visible: false }, { vendor: "Archive", visible: true }];
  assert.deepEqual(listedBrands(suppliers, settings, false), ["Inédite", "Vitra"]);
  assert.deepEqual(listedBrands(suppliers, settings, true), ["Archive", "HAY", "Inédite", "Vitra"]);
  assert.equal(listedBrands(Object.keys(logos), [], false).length, Object.keys(logos).length);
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
