import { ownerWhere, type OwnerScope } from "./context.server";
import db from "../db.server";
import { NO_QUOTE, QUOTE_PARAM } from "../domain/add-target";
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
  if (value === NO_QUOTE) return NO_QUOTE;
  const id = Number(value);
  return value && Number.isSafeInteger(id) && id > 0 ? id : null;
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
  const panel = await quotePanel(shop, wanted, owner);
  if (panel) return panel;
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
    select: { id: true, number: true, title: true, customer: true, state: true },
  });
  if (!q) return null;
  const parsed = readState(q.state);
  if (!parsed) return null;
  const s = parsed.schemaVersion === 1 ? upgradeQuote(parsed) : parsed;
  return {
    id: q.id,
    number: q.number,
    title: q.title,
    customer: q.customer,
    total: totals(s).total,
    sections: quoteSections(s, { empty: true }).map((section) => ({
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

/** La fiche n'a besoin ni des images ni des montants des autres produits. */
export function additionPanel(panel: Awaited<ReturnType<typeof quotePanel>>) {
  if (!panel) return null;
  return {
    id: panel.id,
    sections: panel.sections.map(({ id, title, groups }) => ({
      id,
      title,
      groups: groups.map((group) => ({ id: group.id, name: group.name })),
    })),
  };
}
