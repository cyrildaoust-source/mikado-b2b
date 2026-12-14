import type { LoaderFunctionArgs } from "react-router";
import { InternalRefusal, internalRoute } from "../services/internal.server";
import { importKvadratProduct, kvadratAlready } from "../services/library.server";
import { KVADRAT_PRODUCTS } from "../domain/kvadrat-products";

/*
 * Remplissage de la bibliothèque avec les tissus Kvadrat de la liste
 * (app/domain/kvadrat-products.ts), un produit par appel. Sans effet pour un
 * produit hors liste ou déjà importé : l'appel ne peut rien faire d'autre.
 * GET /internal/kvadrat?product=1000[&dry=1]
 */

/** Un pack Kvadrat peut peser quelques dizaines de Mo : plus de temps que la valeur par défaut. */
export const config = { maxDuration: 300 };

export async function loader({ request }: LoaderFunctionArgs) {
  return internalRoute(request, async (url) => {
    const p = KVADRAT_PRODUCTS.find((x) => x.number === url.searchParams.get("product"));
    if (!p) throw new InternalRefusal("Produit hors de la liste Kvadrat.", 404);
    const dry = url.searchParams.get("dry") === "1";
    if (!dry) {
      const already = await kvadratAlready(p.name);
      if (already) return { product: p.number, collection: p.name, already };
    }
    return importKvadratProduct(p.number, p.name, dry);
  });
}
