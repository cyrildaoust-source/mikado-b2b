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

/**
 * Devis cible : celui de l'adresse, sinon le brouillon modifié en dernier.
 * Le bouton + et le glisser-déposer restent ainsi toujours disponibles.
 */
export async function currentQuotePanel(
  request: Request,
  shop: string,
  owner: OwnerScope,
) {
  const wanted = quoteParam(request);
  if (wanted === NO_QUOTE) return null;
  // Un devis explicite devenu indisponible ne doit jamais rediriger les ajouts vers un autre client.
  if (wanted !== null) return quotePanel(shop, wanted, owner);
  const recent = await db.quote.findFirst({
    where: {
      shop,
      status: "draft",
      ...ownerWhere(owner),
      OR: [
        { conversion: null },
        { conversion: { status: { in: ["preview", "rejected"] } } },
      ],
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  return recent ? quotePanel(shop, recent.id, owner) : null;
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
      groups: section.groups.map((g) => {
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
