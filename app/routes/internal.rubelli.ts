import type { LoaderFunctionArgs } from "react-router";
import { InternalRefusal, internalRoute } from "../services/internal.server";
import { RUBELLI_SLUG } from "../domain/rubelli";
import { importRubelliPage, importRubelliProduct } from "../services/library.server";

/*
 * Remplissage de la bibliothèque avec les coloris Rubelli.
 * GET /internal/rubelli?page=<n>[&dry=1] : les fiches d'une page de la liste « textiles ».
 * GET /internal/rubelli?product=<slug>[&dry=1] : une fiche.
 * Une photo déjà connue est mise à jour, jamais doublée. L'hôte est fixe,
 * l'appel ne peut rien faire d'autre.
 */
export const config = { maxDuration: 300 };

export async function loader({ request }: LoaderFunctionArgs) {
  return internalRoute(request, async (url) => {
    const dry = url.searchParams.get("dry") === "1";
    const page = url.searchParams.get("page");
    if (page !== null) {
      const n = Number(page);
      if (!Number.isInteger(n) || n < 1 || n > 200) throw new InternalRefusal("Page invalide.");
      return importRubelliPage(n, dry);
    }
    const slug = url.searchParams.get("product") || "";
    if (!RUBELLI_SLUG.test(slug)) throw new InternalRefusal("Fiche Rubelli invalide.");
    return importRubelliProduct(slug, dry);
  });
}
