import { productGallery } from "../domain/product-photos";
import type { LoaderFunctionArgs } from "react-router";
import { quotePanel, quoteParam } from "../services/current-quote.server";
import { context, isExternal, catalogReadOnly, ownerScope } from "../services/context.server";
import {
  products,
  customers,
  productsByIds,
  gql,
} from "../services/shopify-api.server";
import {
  brandRules,
  getCatalogProduct,
  demoProducts,
  visibilityQuery,
} from "../services/catalog.server";
import { lineFor } from "../services/catalog-quote.server";
import { publicError } from "../services/errors.server";
import { categoryOfProduct } from "../domain/categories";
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request),
    u = new URL(request.url),
    q = (u.searchParams.get("q") || "").slice(0, 150),
    after = u.searchParams.get("after") || undefined;
  if (u.searchParams.get("kind") === "quote-rooms") {
    const id = quoteParam(request);
    const panel = typeof id === "number" && !catalogReadOnly(c)
      ? await quotePanel(c.shop, id, ownerScope(c)) : null;
    const headers = { "Cache-Control": "private, no-store" };
    if (!panel) return Response.json({ error: "Devis introuvable." }, { status: 404, headers });
    return Response.json({
      id: panel.id, rooms: panel.sections.map(({ id, title }) => ({ id, title })),
    }, { headers });
  }
  if (u.searchParams.get("kind") === "customers" && isExternal(c))
    return Response.json(
      {
        items: [],
        next: null,
        error: "Saisissez les coordonnées de votre client dans le devis.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  if (u.searchParams.get("kind") === "family") {
    const variant = u.searchParams.get("variante") || "",
      sku = (u.searchParams.get("sku") || "").slice(0, 150);
    let family = "",
      product: { numericId: string; title: string; variants: number } | null =
        null;
    try {
      const numericId = await productOfVariant(c.admin, variant, sku);
      const found = numericId
        ? await getCatalogProduct(c.admin, numericId, { specs: false })
        : null;
      if (found) {
        family = found.productType || "";
        product = {
          numericId: found.numericId,
          title: found.title,
          variants: found.productVariants.length,
        };
      } else if (c.admin && /^gid:\/\/shopify\/ProductVariant\/\d+$/.test(variant))
        family =
          (await productsByIds(c.admin, [variant])).items[0]?.family || "";
    } catch {
      // Shopify muet : le catalogue s'ouvre sans proposer de finition.
    }
    return Response.json(
      { family, product },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  if (u.searchParams.get("kind") === "info") {
    const variant = u.searchParams.get("variante") || "",
      sku = (u.searchParams.get("sku") || "").slice(0, 150);
    try {
      const numericId = await productOfVariant(c.admin, variant, sku);
      const product = numericId
        ? await getCatalogProduct(c.admin, numericId)
        : null;
      if (!product)
        return Response.json(
          { product: null },
          { headers: { "Cache-Control": "no-store" } },
        );
      const v =
        product.productVariants.find(
          (x) => x.id === variant || (sku && x.sku === sku),
        ) || product.productVariants[0];
      return Response.json(
        {
          product: {
            numericId: product.numericId,
            variantNumericId: v?.id.split("/").pop() || "",
            title: product.title,
            vendor: product.vendor,
            family: product.productType,
            // Catégorie du catalogue : le lien « Famille » ouvre sa page.
            category: product.productType ? categoryOfProduct(product) : "",
            image: productGallery(product, v)[0]?.url || "",
            finish: v?.title && v.title !== "Default Title" ? v.title : "",
            sku: v?.sku || "",
            description: product.description,
            specs: product.specs,
            adminUrl: c.admin
              ? `https://admin.shopify.com/store/${c.shop.replace(/\.myshopify\.com$/, "")}/products/${product.numericId}`
              : "",
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch {
      return Response.json(
        { error: "Shopify n'a pas répondu. Réessayez dans un instant." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
  }
  if (u.searchParams.get("kind") === "product") {
    let product;
    try {
      product = await getCatalogProduct(
        c.admin,
        u.searchParams.get("produit") || "",
        {
          specs: false,
        },
      );
    } catch {
      return Response.json(
        { error: "Shopify n'a pas répondu. Réessayez dans un instant." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!product)
      return Response.json(
        { error: "Ce produit n'est plus au catalogue." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    const { title, vendor, options, productVariants } = product;
    const cover = productGallery(product)[0];
    const image = cover?.url || "";
    const imageAlt = cover?.alt || title;
    return Response.json(
      { title, vendor, image, imageAlt, options, variants: productVariants },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  if (u.searchParams.get("kind") === "line") {
    try {
      const product = await getCatalogProduct(
        c.admin,
        u.searchParams.get("produit") || "",
        { specs: false },
      ).catch(() => {
        throw Error("Shopify n'a pas répondu. Réessayez dans un instant.");
      });
      if (!product) throw Error("Ce produit n'est plus au catalogue.");
      const line = await lineFor(
        c.admin,
        product,
        u.searchParams.get("variante") || "",
      );
      return Response.json(
        { items: [line], next: null },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (e) {
      return Response.json(
        publicError(e, "catalog", "Produit indisponible."),
        { status: 404 },
      );
    }
  }
  try {
    return Response.json(
      await (u.searchParams.get("kind") === "variants"
        ? productsByIds(c.admin, (u.searchParams.get("ids") || "").split(","))
        : u.searchParams.get("kind") === "customers"
          ? customers(c.admin, q, after)
          : products(
              c.admin,
              q,
              after,
              visibilityQuery(await brandRules(), "product_status"),
            )),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      {
        error:
          "Recherche Shopify indisponible. Vérifiez les autorisations puis réessayez.",
      },
      { status: 502 },
    );
  }
}

async function productOfVariant(
  admin: Awaited<ReturnType<typeof context>>["admin"],
  variant: string,
  sku: string,
): Promise<string> {
  if (admin && /^gid:\/\/shopify\/ProductVariant\/\d+$/.test(variant)) {
    const r = await gql<{
      productVariant: { product: { legacyResourceId: string } } | null;
    }>(
      admin,
      `query VariantProduct($id: ID!) { productVariant(id: $id) { product { legacyResourceId } } }`,
      { id: variant },
    );
    return r.productVariant?.product.legacyResourceId || "";
  }
  if (admin) return "";
  return (
    demoProducts.find((p) =>
      p.productVariants.some((v) => v.id === variant || (sku && v.sku === sku)),
    )?.numericId || ""
  );
}
