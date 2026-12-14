import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { LIBRARY_WIDTHS, getLibraryImage, getLibraryImageSized } from "../services/library.server";
import { isOneOf } from "../domain/one-of";

/**
 * Photo d'une matière de la bibliothèque, pour toute personne connectée à l'outil.
 *
 * Vitesse (14/12/2026) : chaque vignette coûtait 2 s (photo lue chez l'éditeur
 * ou en base, puis réduite) dès qu'une nouvelle instance serveur la servait.
 * Le CDN de Vercel garde maintenant chaque taille sept jours : la première
 * personne connectée qui la demande la fait calculer, les suivantes la
 * reçoivent du CDN. L'adresse porte un identifiant aléatoire connu des seules
 * personnes connectées ; la photo est celle d'un coloris d'éditeur.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  await context(request);
  const w = Number(new URL(request.url).searchParams.get("w"));
  const id = String(params.materialId);
  const img = isOneOf(LIBRARY_WIDTHS, w) ? await getLibraryImageSized(id, w) : await getLibraryImage(id);
  if (!img) throw new Response("Matière introuvable", { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: {
      "Content-Type": img.mime,
      "Cache-Control": "private, max-age=604800",
      "Vercel-CDN-Cache-Control": "max-age=604800, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
