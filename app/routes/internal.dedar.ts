import type { LoaderFunctionArgs } from "react-router";
import { InternalRefusal, internalRoute } from "../services/internal.server";
import { DEDAR_SLUG } from "../domain/dedar";
import { dedarSlugs, importDedarBatch, importDedarProduct } from "../services/library.server";

/*
 * Remplissage de la bibliothèque avec les coloris Dedar, une fiche par appel.
 * GET /internal/dedar?list=1 : fiches du plan du site.
 * GET /internal/dedar?product=<slug>[&dry=1] : une fiche.
 * GET /internal/dedar?from=<n> : 40 fiches du plan à partir de la n-ième.
 * Une vignette déjà connue est mise à jour, jamais doublée. L'hôte est fixe,
 * l'appel ne peut rien faire d'autre.
 */
export const config = { maxDuration: 300 };

export async function loader({ request }: LoaderFunctionArgs) {
  return internalRoute(request, async (url) => {
    if (url.searchParams.get("list") === "1") return { products: await dedarSlugs() };
    const from = url.searchParams.get("from");
    if (from !== null) {
      const n = Number(from);
      if (!Number.isInteger(n) || n < 0) throw new InternalRefusal("Départ invalide.");
      return importDedarBatch(n, 40);
    }
    const slug = url.searchParams.get("product") || "";
    if (!DEDAR_SLUG.test(slug)) throw new InternalRefusal("Fiche Dedar invalide.");
    return importDedarProduct(slug, url.searchParams.get("dry") === "1");
  });
}
