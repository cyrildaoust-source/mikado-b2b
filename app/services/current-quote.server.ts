import { ownerWhere, type OwnerScope } from "./context.server";
import db from "../db.server";
import { NO_QUOTE, QUOTE_PARAM, UNASSIGNED_ROOM } from "../domain/add-target";
import {
  readState,
  extraKind,
  quoteSections,
  totals,
  upgradeQuote,
} from "../domain/quote";

// Devis cible du catalogue et de la fiche (audit architecte, constat 10,
// 15/12/2026) : lu dans l'adresse (?devis=…), plus dans un cookie. Deux
// onglets ouverts sur deux devis ne se mélangent plus.

export function quoteParam(request: Request): number | typeof NO_QUOTE | null {
  const value = new URL(request.url).searchParams.get(QUOTE_PARAM);
  if (value === null) return null;
  const id = Number(value);
  return /^[1-9]\d*$/.test(value) && id <= 2147483647 ? id : NO_QUOTE;
}

// Une visite sans devis explicite ne doit jamais cibler le dernier client consulté.
export async function currentQuotePanel(
  request: Request,
  shop: string,
  owner: OwnerScope,
) {
  const wanted = quoteParam(request);
  return typeof wanted === "number" ? quotePanel(shop, wanted, owner) : null;
}

export async function quotePanel(
  shop: string,
  id: number | null,
  owner: OwnerScope,
) {
  if (id === null) return null;
  const q = await db.quote.findFirst({
    where: {
      id,
      shop,
      status: "draft",
      ...ownerWhere(owner),
      OR: [
        { conversion: null },
        { conversion: { status: { in: ["preview", "rejected"] } } },
      ],
    },
    select: { id: true, number: true, title: true, state: true },
  });
  if (!q) return null;
  const parsed = readState(q.state);
  if (!parsed) return null;
  const s = parsed.schemaVersion === 1 ? upgradeQuote(parsed) : parsed;
  return {
    id: q.id,
    number: q.number,
    title: q.title,
    total: totals(s).total,
    sections: quoteSections(s, { empty: true }).filter((section) => section.id !== UNASSIGNED_ROOM).map((section) => ({
      id: section.id,
      title: section.title,
      groups: section.groups.filter((g) => !g.items.some((i) => i.pendingQuote)).map((g) => {
        const chosen = g.items.find((i) => i.id === g.selected) || g.items[0];
        return {
          id: g.id,
          name: chosen?.name || "Produit",
          image: chosen?.image || "",
          alternatives: g.items.length - 1,
          options: s.extras.filter((e) => e.parent === g.id).length,
        };
      }),
    })),
    options: s.extras.filter((e) => extraKind(s, e) === "service").length,
  };
}
