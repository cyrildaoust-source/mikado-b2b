import type { LoaderFunctionArgs } from "react-router";
import { resolveShare } from "../services/share.server";
import { placeAddress, placesEnabled, suggestAddresses } from "../services/places.server";
import { publicMessage } from "../services/errors.server";
import { underLimit } from "../services/throttle.server";

const NO_STORE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

/**
 * Recherche d'adresse (Google Places) pour le client qui accepte en ligne
 * (test complet du 14/12/2026) : mêmes suggestions que dans l'outil, servies
 * seulement derrière un lien de proposition encore ouvert, et plafonnées par
 * lien pour qu'un lien partagé ne serve pas de recherche gratuite.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const share = await resolveShare(String(params.token), false);
  if (share.status !== "open" || share.quoteStatus !== "draft")
    return Response.json({ enabled: false, suggestions: [] }, { status: 404, headers: NO_STORE });
  if (!placesEnabled()) return Response.json({ enabled: false, suggestions: [] }, { headers: NO_STORE });
  if (!(await underLimit(`places:share:${share.shareId}`, 150, 60)))
    return Response.json({ enabled: false, suggestions: [] }, { status: 429, headers: NO_STORE });
  const url = new URL(request.url);
  const session = (url.searchParams.get("s") || "").slice(0, 64);
  const id = url.searchParams.get("id");
  const region = (url.searchParams.get("pays") || "").toLowerCase();
  // Langue du client, celle de la proposition (constat 35).
  const lang = share.state.language;
  try {
    if (id) return Response.json({ enabled: true, address: await placeAddress(id, session, lang) }, { headers: NO_STORE });
    const suggestions = await suggestAddresses(url.searchParams.get("q") || "", session, region, lang);
    return Response.json({ enabled: true, suggestions }, { headers: NO_STORE });
  } catch (e) {
    return Response.json(
      { enabled: true, suggestions: [], error: publicMessage(e, "adresses", "Recherche indisponible.") },
      { status: 502, headers: NO_STORE },
    );
  }
}
