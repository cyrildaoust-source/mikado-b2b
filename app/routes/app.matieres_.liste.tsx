import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { libraryShelf } from "../services/library.server";
import { toLibraryRow } from "../domain/library";

/**
 * Toute la bibliothèque de matières, pour la recherche de l'étagère du mood
 * board. Lue une fois quand on cherche, puis gardée cinq minutes par le
 * navigateur : elle ne voyage plus avec chaque ouverture d'une planche.
 * Réservée aux comptes connectés, comme les photos des matières.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  await context(request);
  const { all } = await libraryShelf();
  return Response.json(all.map(toLibraryRow), {
    headers: { "Cache-Control": "private, max-age=300" },
  });
}
