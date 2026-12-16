import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { context, ownerScope, ownerWhere } from "../services/context.server";
import { listCatalog } from "../services/catalog.server";
import { tidy } from "../domain/typography";

/**
 * Recherche de la palette ⌘K (Cyril, 14/12/2026) : devis, clients et
 * produits en une réponse courte. Les devis sont ceux que le compte voit déjà
 * dans « Mes devis » ; les clients sont ceux de ces devis.
 */
export type SearchResult = {
  quotes: { id: number; number: string | null; title: string; customer: string; owner?: string }[];
  customers: string[];
  products: { numericId: string; title: string; vendor: string }[];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const q = (new URL(request.url).searchParams.get("q") || "").trim().slice(0, 100);
  const empty: SearchResult = { quotes: [], customers: [], products: [] };
  const headers = { "Cache-Control": "no-store" };

  if (q.length < 2) return Response.json(empty, { headers });
  const showOwner = c.user?.role === "admin";
  const text = { contains: q, mode: "insensitive" } as const;

  const [quotes, catalogue] = await Promise.all([
    db.quote.findMany({
      where: {
        shop: c.shop,
        ...ownerWhere(ownerScope(c)),
        status: { notIn: ["archived", "deleted"] },
        OR: [
          { title: text },
          { customer: text },
          { number: text },
          ...(showOwner ? [{ owner: { role: "architect", name: text } }] : []),
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: {
        id: true,
        number: true,
        title: true,
        customer: true,
        owner: showOwner ? { select: { name: true } } : false,
      },
    }),
    // Shopify muet : les devis s'affichent quand même.
    listCatalog(c.admin, { q }).catch(() => null),
  ]);

  const needle = q.toLocaleLowerCase("fr");

  const customers = [
    ...new Set(
      quotes
        .map((x) => x.customer.trim())
        .filter((name) => name && name.toLocaleLowerCase("fr").includes(needle)),
    ),
  ].slice(0, 5);

  const result: SearchResult = {
    quotes: quotes.slice(0, 6).map(({ owner, ...quote }) =>
      showOwner && owner ? { ...quote, owner: owner.name } : quote,
    ),
    customers,
    products: (catalogue?.items ?? []).slice(0, 6).map((p) => ({
      numericId: p.numericId,
      title: tidy(p.title),
      vendor: p.vendor,
    })),
  };

  return Response.json(result, { headers });
}
