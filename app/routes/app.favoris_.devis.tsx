import type { ActionFunctionArgs } from "react-router";
import { context, ownerScope, requireCanCreateQuotes } from "../services/context.server";
import { readForm } from "../services/form.server";
import { getCatalogProduct } from "../services/catalog.server";
import { addToQuote, parsePlacement, undoAdd } from "../services/catalog-quote.server";
import { FAVORITES_MAX, favoriteId, variantGid } from "../domain/favorites";

/**
 * Tout un dossier de favoris ajouté au devis ouvert, dans la pièce choisie
 * (Cyril, 08/12/2026). Les finitions sont déjà choisies : celle gardée au
 * rangement, sinon celle choisie juste avant l'envoi. « Annuler » retire les
 * lignes ajoutées. Réponses JSON.
 */
export async function action({ request }: ActionFunctionArgs) {
  const c = await context(request);
  requireCanCreateQuotes(c);
  const form = await readForm(request);
  const quoteId = Number(form.get("quote"));
  if (!Number.isSafeInteger(quoteId))
    return Response.json({ error: "Choisissez d'abord un devis." }, { status: 400 });
  if (form.get("intent") === "undo") {
    for (const line of form.getAll("ligne").slice(0, FAVORITES_MAX))
      await undoAdd({
        shop: c.shop,
        owner: ownerScope(c),
        quoteId,
        lineId: String(line).slice(0, 100),
      }).catch(() => null);
    return Response.json({ ok: true });
  }
  const placement = parsePlacement(String(form.get("placement") || ""));
  const lines: string[] = [];
  const missed: string[] = [];
  for (const raw of form.getAll("item").slice(0, FAVORITES_MAX)) {
    const [p, v] = String(raw).split("|");
    const productId = favoriteId(p),
      variantId = variantGid(v);
    if (!productId || !variantId) continue;
    try {
      const product = await getCatalogProduct(c.admin, productId, { specs: false });
      if (!product) throw Error("absent");
      const { lineId } = await addToQuote({
        shop: c.shop,
        admin: c.admin,
        owner: ownerScope(c),
        ownerId: c.user?.id || null,
        product,
        variantId,
        qty: 1,
        quoteId,
        placement,
      });
      lines.push(lineId);
    } catch (e) {
      if (e instanceof Error && /Devis introuvable/.test(e.message))
        return Response.json({ error: "Ce devis n'est plus modifiable.", lines }, { status: 400 });
      missed.push(productId);
    }
  }
  return Response.json({ ok: true, lines, missed });
}

export const loader = () => new Response(null, { status: 404 });
