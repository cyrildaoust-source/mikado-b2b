import { ownerWhere, type OwnerScope } from "./context.server";
import { createCookie } from "react-router";
import db from "../db.server";
import {
  readState,
  quoteSections,
  totals,
  upgradeQuote,
} from "../domain/quote";

// Devis ouvert en dernier : la fiche produit l'affiche à côté pour y ajouter
// une variante (dans une pièce, en alternative ou en option).
const cookie = createCookie("mikado_devis", {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 30,
});

// « Fermer » se retient aussi : sans cela le dernier brouillon se rouvrirait
// tout seul à la visite suivante.
const CLOSED = "ferme";

export async function rememberQuote(id: number | null) {
  return cookie.serialize(id ?? CLOSED);
}

export async function currentQuoteId(request: Request) {
  const value = await cookie.parse(request.headers.get("Cookie"));
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Devis ouvert à côté du catalogue. Sans choix retenu (première visite, cookie
 * expiré, devis envoyé depuis), le brouillon modifié en dernier s'ouvre : le
 * bouton + et le glisser-déposer restent ainsi toujours disponibles. Un devis
 * fermé à la main reste fermé.
 */
export async function currentQuotePanel(
  request: Request,
  shop: string,
  owner: OwnerScope,
) {
  const value = await cookie.parse(request.headers.get("Cookie"));
  if (value === CLOSED) return null;
  const panel = await quotePanel(shop, await currentQuoteId(request), owner);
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

/** Résumé du devis ouvert, s'il est encore modifiable par cette personne. */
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
  // Constat 70 : un devis illisible n'est plus le « devis ouvert ».
  const parsed = readState(q.state);
  if (!parsed) return null;
  const s = parsed.schemaVersion === 1 ? upgradeQuote(parsed) : parsed;
  return {
    id: q.id,
    number: q.number,
    title: q.title,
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
    // Prestations hors produits ; les options sont comptées sous leur produit.
    options: s.extras.filter(
      (e) => !e.deliveryFee && !s.groups.some((g) => g.id === e.parent),
    ).length,
  };
}
