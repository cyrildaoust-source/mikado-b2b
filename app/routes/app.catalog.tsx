import { presentation } from "../services/pro-price.server";
import type { LoaderFunctionArgs } from "react-router";
import { context, isExternal } from "../services/context.server";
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
import { categoryOfProduct } from "../domain/categories";
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request),
    u = new URL(request.url),
    q = (u.searchParams.get("q") || "").slice(0, 150),
    after = u.searchParams.get("after") || undefined;
  // Constat 13 : en mode présentation, aucune suggestion d'autres clients.
  if (u.searchParams.get("kind") === "customers" && presentation(request))
    return Response.json({ items: [], next: null });
  if (u.searchParams.get("kind") === "customers" && isExternal(c))
    // Les clients de la boutique restent privés : l'architecte saisit les siens.
    return Response.json(
      {
        items: [],
        next: null,
        error: "Saisissez les coordonnées de votre client dans le devis.",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  if (u.searchParams.get("kind") === "family") {
    // Famille d'un produit déjà au devis (lignes ajoutées avant qu'on l'enregistre),
    // et le produit lui-même : « Alternative » propose d'abord ses autres
    // finitions (Cyril, 08/12/2026, la Plia laquée puis la Plia en rotin).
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
    // Fiche résumée d'un produit du devis (Cyril, 05/12/2026) : photo, marque,
    // finition, prix, caractéristiques et lien vers la fiche complète.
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
            image: v?.image || product.image,
            finish: v?.title && v.title !== "Default Title" ? v.title : "",
            sku: v?.sku || "",
            description: product.description,
            specs: product.specs,
            // Lien Shopify pour Mikado Deco, qui n'a pas la fiche du catalogue pro.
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
    // Finitions d'un produit, pour les choisir au moment de l'ajout.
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
    const { title, vendor, image, imageAlt, options, productVariants } =
      product;
    return Response.json(
      { title, vendor, image, imageAlt, options, variants: productVariants },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  if (u.searchParams.get("kind") === "line") {
    // Une carte du catalogue glissée dans le devis : même ligne que l'ajout
    // rapide, avec les mêmes règles de visibilité des marques.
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
        { error: e instanceof Error ? e.message : "Produit indisponible." },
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
              // Hors admin Shopify : mêmes fiches que le catalogue pro.
              c.embedded
                ? undefined
                : visibilityQuery(await brandRules(), "product_status"),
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

/** Produit (identifiant numérique) d'une variante du devis, ou d'une
 * référence en démonstration. Vide si on ne le retrouve pas. */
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
