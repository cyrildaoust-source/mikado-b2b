import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { addressDetails, suggestAddresses } from "../services/places.server";
import { citiesFor } from "../services/postcodes.server";

/**
 * Aide à la saisie de l'adresse du cabinet, pour un compte connecté :
 * ?q= suggestions Google, ?place= détail de l'adresse choisie, ?cp= communes
 * d'un code postal belge (sans Google).
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!c.user) throw new Response("Introuvable", { status: 404 });
  const p = new URL(request.url).searchParams;
  const session = (p.get("s") || "").slice(0, 64);
  const json = (body: unknown) =>
    Response.json(body, { headers: { "Cache-Control": "private, no-store" } });
  const cp = p.get("cp");
  if (cp !== null) return json({ cities: citiesFor(cp.trim().slice(0, 4)) });
  try {
    const place = p.get("place");
    if (place) return json({ address: await addressDetails(place, session) });
    const q = (p.get("q") || "").trim().slice(0, 200);
    if (q.length < 3) return json({ suggestions: [] });
    return json({ suggestions: await suggestAddresses(q, session) });
  } catch (e) {
    // Google injoignable : l'adresse se saisit à la main.
    console.error("Recherche d'adresse", e);
    return json({ suggestions: [], address: null, unavailable: true });
  }
}
