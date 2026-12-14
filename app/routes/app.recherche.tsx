import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { context, ownerScope } from "../services/context.server";
import { listQuotes } from "../services/quotes.server";

/**
 * Recherche de la palette Cmd+K (audit, constat 18) : au plus 8 devis visibles
 * par le compte (même requête et même périmètre que la liste « Devis »), et,
 * pour l'équipe, les architectes par nom ou e-mail. Réponse JSON.
 */
export const SEARCH_LIMIT = 8;

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw new Response("Introuvable", { status: 404 });
  const q = (new URL(request.url).searchParams.get("q") || "")
    .trim()
    .slice(0, 150);
  const admin = c.user?.role === "admin";
  if (!q) return Response.json({ q, quotes: [], architects: [] });
  const term = q.replace(/^#/, "");
  const [found, architects] = await Promise.all([
    listQuotes(c.shop, term, "all", 1, ownerScope(c)),
    admin && term.length >= 2
      ? db.user.findMany({
          where: {
            role: "architect",
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { email: { contains: term, mode: "insensitive" } },
            ],
          },
          orderBy: { name: "asc" },
          take: 5,
          select: { id: true, name: true, email: true, active: true },
        })
      : [],
  ]);
  return Response.json(
    {
      q,
      quotes: found.quotes.slice(0, SEARCH_LIMIT).map((x) => ({
        id: x.id,
        number: x.number,
        title: x.title,
        customer: x.customer,
        status: x.status,
        owner: admin ? (x.owner?.name ?? null) : null,
      })),
      architects,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
