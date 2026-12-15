import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { context, ownerScope } from "../services/context.server";
import { listQuotes } from "../services/quotes.server";
import { allVendors, listCatalog, visibleVendors } from "../services/catalog.server";
import { fold, matchReason } from "../domain/search-fold";

/**
 * Recherche de la palette Cmd+K (relecture 2, défauts 1 et 15 ; Mobbin W8
 * Devin, Gumloop) : une réponse JSON par type d'entité, chacun limité.
 *
 * - devis : n°, titre ou client, même périmètre que la liste « Devis » ;
 * - architectes (équipe) : nom ou e-mail ;
 * - marques : nom de la marque, parmi celles que le compte voit ;
 * - produits : titre ou référence (SKU), par la recherche du catalogue ;
 * - commandes (équipe) : projet commandé, par n°, titre, client, marque ou
 *   référence chez la marque.
 *
 * `type` restreint la recherche à un seul type (préfixe « d: », « a: »,
 * « m: », « p: », « c: » tapé dans la palette).
 */
export const SEARCH_LIMIT = 8;
const SMALL = 5;

export const SEARCH_TYPES = ["devis", "architectes", "marques", "produits", "commandes"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

const empty = { quotes: [], architects: [], brands: [], products: [], orders: [] };

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw new Response("Introuvable", { status: 404 });
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 150);
  const only = SEARCH_TYPES.find((x) => x === url.searchParams.get("type")) ?? null;
  const admin = c.user?.role === "admin";
  if (!q) return Response.json({ q, ...empty });
  const term = q.replace(/^#/, "");
  const want = (x: SearchType) => !only || only === x;
  const long = term.length >= 2;
  const [found, architects, vendors, products, orders] = await Promise.all([
    want("devis") ? listQuotes(c.shop, term, "all", 1, ownerScope(c)) : null,
    admin && long && want("architectes")
      ? db.user.findMany({
          where: {
            role: "architect",
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { email: { contains: term, mode: "insensitive" } },
            ],
          },
          orderBy: { name: "asc" },
          take: SMALL,
          select: { id: true, name: true, email: true, active: true },
        })
      : [],
    long && want("marques")
      ? (admin ? allVendors(c.admin) : visibleVendors(c.admin)).catch(() => [] as string[])
      : ([] as string[]),
    long && want("produits")
      ? listCatalog(c.admin, { q: term }).then((l) => l.items.slice(0, SMALL)).catch(() => [])
      : [],
    admin && long && want("commandes")
      ? db.quote.findMany({
          where: {
            shop: c.shop,
            status: { notIn: ["archived", "deleted"] },
            AND: [
              {
                OR: [
                  { status: "converted" },
                  { decisions: { some: { status: { in: ["signed", "invoiced"] } } } },
                ],
              },
              {
                OR: [
                  { number: { contains: term, mode: "insensitive" } },
                  { title: { contains: term, mode: "insensitive" } },
                  { customer: { contains: term, mode: "insensitive" } },
                  {
                    brandOrders: {
                      some: {
                        OR: [
                          { vendor: { contains: term, mode: "insensitive" } },
                          { reference: { contains: term, mode: "insensitive" } },
                        ],
                      },
                    },
                  },
                ],
              },
            ],
          },
          orderBy: { updatedAt: "desc" },
          take: SMALL,
          select: {
            id: true,
            number: true,
            title: true,
            deliveredAt: true,
            brandOrders: { select: { vendor: true, reference: true } },
          },
        })
      : [],
  ]);
  const t = fold(term);
  return Response.json(
    {
      q,
      quotes: (found?.quotes ?? []).slice(0, SEARCH_LIMIT).map((x) => ({
        id: x.id,
        number: x.number,
        title: x.title,
        customer: x.customer,
        status: x.status,
        owner: admin ? (x.owner?.name ?? null) : null,
        // Pourquoi ce devis sort : la ligne qui correspond (W8 Vapi).
        match: matchReason(x, term),
      })),
      architects,
      brands: vendors
        .filter((v) => v && v !== "Mikado Deco" && fold(v).includes(t))
        .sort((a, b) => Number(!fold(b).startsWith(t)) - Number(!fold(a).startsWith(t)) || a.localeCompare(b, "fr"))
        .slice(0, SMALL),
      products: products.map((p) => ({
        id: p.numericId,
        variant: p.variantNumericId,
        title: p.title,
        vendor: p.vendor,
        finish: p.variantTitle,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        number: o.number,
        title: o.title,
        delivered: !!o.deliveredAt,
        vendors: [...new Set(o.brandOrders.map((b) => b.vendor))],
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
