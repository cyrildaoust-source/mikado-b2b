import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { load } from "cheerio";
import { compatibleParts } from "../app/services/compatible-parts.server";
import type { CompatiblePart } from "../app/domain/spare-parts";
import { ProductDetails } from "../app/components/catalog/Specs";
import { catalogueLinks, NO_QUOTE } from "../app/domain/add-target";

const parts = [
  { numericId: "123", title: "Diffuseur pour P2" },
  { numericId: "456", title: "Câble pour P2" },
];

function fiche(spareParts: CompatiblePart[], target: string | null, description = "", sku?: string) {
  const product = createElement(ProductDetails, {
    vendor: "Marque",
    description,
    groups: [],
    variant: sku ? { sku, title: "Finition", options: [] } : undefined,
    spareParts,
    keepQuote: catalogueLinks(target),
  });
  return load(renderToStaticMarkup(createElement(StaticRouter, { location: "/app/catalogue/1" }, product)));
}

test("fiche sans pièce de rechange : aucun volet vide, les autres volets restent accessibles", () => {
  assert.equal(fiche([], null)("body").html(), "");
  const $ = fiche([], null, "Une lampe");
  assert.equal($("details").length, 1);
  assert.equal($("summary").text(), "À propos du produit");
});

test("pièces de rechange : volet replié même seul, lien vers chaque fiche avec le devis courant", () => {
  const $ = fiche(parts, "42");
  assert.equal($("details").length, 1);
  assert.equal($("details[open], form").length, 0);
  assert.equal($("summary").text(), "Pièces de rechange");
  assert.equal($("details a").length, parts.length);
  for (const { numericId, title } of parts) {
    assert.equal($(`details a[href="/app/catalogue/${numericId}?devis=42"]`).text(), title);
  }
  assert.equal(fiche(parts, NO_QUOTE)("a").first().attr("href"), "/app/catalogue/123?devis=aucun");
  assert.equal(fiche(parts, null)("a").first().attr("href"), "/app/catalogue/123");
});

test("chaque taille propose sa propre pièce et sa variante, après les autres volets", () => {
  const links = [
    { ...parts[0], variant: "7", skus: ["P2-S"] },
    { ...parts[0], variant: "8", skus: ["P2-L"] },
  ];
  for (const [sku, variant] of [["P2-S", "7"], ["P2-L", "8"]]) {
    const $ = fiche(links, "42", "Un produit", sku);
    assert.equal($("details").last().find("summary").text(), "Pièces de rechange");
    assert.equal($("a").length, 1);
    assert.equal($("a").attr("href"), `/app/catalogue/123?variante=${variant}&devis=42`);
  }
  assert.equal(fiche(links, null, "", "P2-M")("details").length, 0);
  assert.equal(fiche(links, null)("details").length, 0);
});

const parent = { id: "gid://shopify/Product/1", vendor: "Marque", sparePart: false };

test("aucune lecture si le champ est absent, invalide ou placé sur une pièce", async () => {
  const admin = { graphql: async (): Promise<Response> => assert.fail("appel inattendu") };
  for (const value of [undefined, "{", '{"version":2,"links":[{"id":"2"}]}',
    '{"version":1,"links":[{"id":"2","skus":[]}]}', '{"version":1,"links":[{"id":"../2"}]}']) {
    assert.deepEqual(await compatibleParts(admin, parent, value, () => true), []);
  }
  assert.deepEqual(await compatibleParts(admin, { ...parent, sparePart: true },
    '{"version":1,"links":[{"id":"2"}]}', () => true), []);
});

test("une seule lecture filtrée exclut doublons, retraits, autres marques et variantes mal rattachées", async () => {
  const part = (id: number) => ({
    id: `gid://shopify/Product/${id}`, title: "Abat-jour", productType: "Pièce",
    vendor: parent.vendor, status: "DRAFT", tags: ["piece-de-rechange"],
  });
  const variant = (id: number) => ({
    id: `gid://shopify/ProductVariant/${id}`, title: "Bleu", product: part(7),
  });
  const nodes = [part(1), part(2), part(2), { ...part(3), tags: [] }, null,
    { ...part(5), vendor: "Autre" }, { ...part(6), status: "ARCHIVED" }, variant(91), variant(92)];
  const links = ["1", "2", "2", "3", "4", "5", "6"].map((id) => ({ id }));
  let reads = 0;
  const result = await compatibleParts({
    graphql: async () => {
      reads++;
      return Response.json({ data: { nodes } });
    },
  }, parent, JSON.stringify({
    version: 1,
    links: [...links, { id: "7", variant: "91", skus: ["M"] }, { id: "8", variant: "92" }],
  }), (p) => p.status !== "ARCHIVED");
  assert.equal(reads, 1);
  assert.deepEqual(result.map((x) => x.numericId), ["2", "7"]);
  assert.deepEqual(result[1], { numericId: "7", title: "Abat-jour · Bleu", variant: "91", skus: ["M"] });
});
