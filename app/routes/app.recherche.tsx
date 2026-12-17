import type { LoaderFunctionArgs } from "react-router";
import { literalFold, paletteTerm } from "../domain/search-fold";
import { paletteQuotes } from "../services/quotes.server";
import { context, ownerScope } from "../services/context.server";
import { demoThumbnail, listCatalog } from "../services/catalog.server";
import { tidy } from "../domain/typography";

/**
 * Recherche de la palette ⌘K (Cyril, 14/12/2026) : devis, clients et
 * produits en une réponse courte. Les devis sont ceux que le compte voit déjà
 * dans « Mes devis » ; les clients sont ceux de ces devis.
 */
export type SearchResult = {
  term: string;
  quotes: { id: number; number: string | null; title: string; customer: string; owner?: string }[];
  customers: string[];
  products: { numericId: string; title: string; vendor: string; image: string; variantNumericId?: string; variantTitle: string }[];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const q = paletteTerm(new URL(request.url).searchParams.get("q") || "");
  const empty: SearchResult = { term: q, quotes: [], customers: [], products: [] };
  const headers = { "Cache-Control": "no-store" };

  if (q.length < 2) return Response.json(empty, { headers });
  const showOwner = c.user?.role === "admin";

  const [quotes, catalogue] = await Promise.all([
    paletteQuotes(c.shop, q, ownerScope(c), showOwner),
    // Shopify muet : les devis s'affichent quand même.
    listCatalog(c.admin, { q }).catch(() => null),
  ]);

  const needle = literalFold(q);

  const customers = [
    ...new Set(
      quotes
        .map((x) => x.customer.trim())
        .filter((name) => name && literalFold(name).includes(needle)),
    ),
  ].slice(0, 5);

  const result: SearchResult = {
    term: q,
    quotes: quotes.slice(0, 6).map(({ owner, ...quote }) =>
      showOwner && owner != null ? { ...quote, owner } : quote,
    ),
    customers,
    products: (catalogue?.items ?? []).slice(0, 6).map((p) => ({
      numericId: p.numericId,
      title: tidy(p.title),
      image: c.demo && p.image ? demoThumbnail(p.image) : p.image || "",
      vendor: p.vendor,
      variantNumericId: p.variantTitle || p.variants === 1 ? p.variantNumericId : undefined,
      variantTitle: p.variantTitle,
    })),
  };

  return Response.json(result, { headers });
}
