import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { placeAddress, placesEnabled, suggestAddresses } from "../services/places.server";
import { publicMessage } from "../services/errors.server";

/**
 * Recherche d'adresse (Google Places) pour les champs d'adresse de l'outil :
 * `?q=` renvoie des suggestions, `?id=` l'adresse découpée. Utilisateurs
 * connectés seulement ; `s` est le jeton de session du navigateur.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  await context(request);
  if (!placesEnabled()) return Response.json({ enabled: false, suggestions: [] });
  const url = new URL(request.url);
  const session = (url.searchParams.get("s") || "").slice(0, 64);
  const id = url.searchParams.get("id");
  try {
    if (id) return Response.json({ enabled: true, address: await placeAddress(id, session) });
    const region = (url.searchParams.get("pays") || "").toLowerCase();
    const suggestions = await suggestAddresses(url.searchParams.get("q") || "", session, region);
    return Response.json({ enabled: true, suggestions });
  } catch (e) {
    return Response.json(
      { enabled: true, suggestions: [], error: publicMessage(e, "adresses", "Recherche indisponible.") },
      { status: 502 },
    );
  }
}
