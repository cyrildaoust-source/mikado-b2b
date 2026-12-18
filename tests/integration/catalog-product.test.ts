import test from "node:test";
import assert from "node:assert/strict";
import { CatalogDataError, getCatalogProduct } from "../../app/services/catalog.server";

const colors = ["Noir", "Bleu", "Vert", "Rouge", "Brun", "Argent", "Anthracite", "Olive", "Blanc"];
const ropes = ["Corde noire", "Corde naturelle"];
const gap = new Set(["Olive|Corde noire", "Blanc|Corde noire"]);

function fixture() {
  const variants = ropes.flatMap((r) =>
    colors.flatMap((c) => gap.has(`${c}|${r}`) ? [] : [{
        id: `gid://shopify/ProductVariant/${c}-${r.length}`,
        title: `${c} / ${r}`,
        sku: `TEST-${c}-${r.length}`,
        price: r === "Corde noire" ? "786.00" : "699.00",
        selectedOptions: [
          { name: "Couleur", value: c },
          { name: "Cordage", value: r },
        ],
        media: { nodes: [{ preview: { image: { url: `https://cdn.example/${c}.jpg` } } }] },
      }]),
  );
  const product = {
    id: "gid://shopify/Product/10254131921225",
    title: "Chaise test",
    vendor: "Marque test",
    productType: "Chaise",
    status: "ACTIVE",
    featuredMedia: null,
    priceRangeV2: { minVariantPrice: { amount: "699.0" }, maxVariantPrice: { amount: "786.0" } },
    variantsCount: { count: variants.length },
    leadTime: null,
    description: "",
    media: { nodes: [{ image: { url: "https://cdn.example/cover.jpg", altText: null } }] },
    options: [
      { name: "Couleur", values: colors },
      { name: "Cordage", values: ropes },
    ],
    variants: { nodes: variants },
  };
  const metafields = [
    { namespace: "custom", key: "designer", type: "single_line_text_field", value: "Designer test", definition: { name: "Designer" }, references: null },
    {
      namespace: "shopify", key: "color-pattern", type: "list.metaobject_reference",
      value: JSON.stringify([1, 2, 3, 4, 5, 6].map((i) => `gid://shopify/Metaobject/${i}`)),
      definition: { name: "Couleur" },
      references: { nodes: [{ displayName: "Noir" }, { displayName: "Bleu" }, { displayName: "Vert" }, { displayName: "Rouge" }] },
    },
    {
      namespace: "custom", key: "models_3d", type: "multi_line_text_field",
      value: JSON.stringify({ files: [{ format: "3D", url: "https://example.com/3d.zip" }], page: "https://example.com/p" }),
      definition: { name: "Modèles 3D" }, references: null,
    },
  ];
  return { product, metafields };
}

const adminFor = (f: ReturnType<typeof fixture>) =>
  // SAFETY: fixture partielle : le test n'exerce que ces champs.
  ({
    graphql: async (q: string) =>
      new Response(
        JSON.stringify({
          data: /CatalogSpecs/.test(q)
            ? { product: { metafields: { nodes: f.metafields } } }
            : /CatalogProduct/.test(q)
              ? { product: f.product }
              : { shop: { name: "Test", currencyCode: "EUR", taxesIncluded: true } },
        }),
      ),
  }) as never;

test("fiche à 16 finitions sur grille incomplète : s'ouvre avec toutes ses variantes", async () => {
  const p = (await getCatalogProduct(adminFor(fixture()), "10254131921225"))!;
  assert.equal(p.productVariants.length, 16);
  assert.equal(p.minPrice, 57769, "699 TVAC = 577,69 HTVA");
  assert.equal(p.hiddenVariants, 0);
  assert.ok(p.models3d);
});

test("donnée facultative absente ou variante illisible : variantes fiables gardées", async () => {
  const f = fixture();
  f.product.variants.nodes[3] = { ...f.product.variants.nodes[3], price: "7,86" };
  Object.assign(f.product.variants.nodes[4], { media: null });
  Object.assign(f.product, { priceRangeV2: null, media: null, options: null });
  f.metafields[2].value = "{cassé";
  const p = (await getCatalogProduct(adminFor(f), "10254131921225"))!;
  assert.equal(p.productVariants.length, 15);
  assert.equal(p.hiddenVariants, 1);
  assert.equal(p.minPrice, 57769);
  assert.deepEqual(p.images, []);
  assert.deepEqual(p.options, []);
});

test("aucune variante lisible : erreur fournisseur explicite, pas une fiche vide", async () => {
  const f = fixture();
  f.product.variants.nodes = f.product.variants.nodes.map((v) => ({ ...v, price: "n/a" }));
  await assert.rejects(() => getCatalogProduct(adminFor(f), "10254131921225"), CatalogDataError);
});

test("une finition sur la page suivante retrouve sa pièce et reste disponible pour le devis", async () => {
  const { product } = fixture();
  const last = product.variants.nodes.at(-1)!;
  const piece = { id: "gid://shopify/Product/99", title: "Housse", vendor: product.vendor,
    status: "DRAFT", productType: "Housse", tags: ["rechange"] };
  const links = [{ id: "99", skus: [last.sku] }];
  const first = {
    ...product,
    parts: { value: JSON.stringify({ version: 1, links }) },
    variants: { nodes: product.variants.nodes.slice(0, -1), pageInfo: { hasNextPage: true, endCursor: "suite" } },
  };
  let reads = 0;
  const admin = {
    graphql: async (q: string, options?: { variables?: { after?: unknown } }) => {
      if (q.includes("MoreProductVariants")) {
        assert.equal(options?.variables?.after, "suite");
        return Response.json({ data: { product: { variants: {
          nodes: [last], pageInfo: { hasNextPage: false, endCursor: "fin" },
        } } } });
      }
      if (q.includes("CompatibleParts")) {
        reads++;
        return Response.json({ data: { nodes: [piece] } });
      }
      if (q.includes("CatalogSpecs")) return Response.json({ data: { product: null } });
      if (q.includes("CatalogProduct")) return Response.json({ data: { product: first } });
      return Response.json({ data: { shop: { name: "Test", currencyCode: "EUR", taxesIncluded: true } } });
    },
  };
  for (const specs of [true, false]) {
    const p = (await getCatalogProduct(admin, "10254131921225", { specs }))!;
    assert.equal(p.productVariants.length, product.variants.nodes.length);
    assert.equal(p.productVariants.at(-1)?.sku, last.sku);
    assert.equal(p.hiddenVariants, 0);
    assert.equal(p.spareParts?.length, specs ? 1 : 0);
    if (specs) assert.deepEqual(p.spareParts?.[0].skus, [last.sku]);
  }
  assert.equal(reads, 1);
});
