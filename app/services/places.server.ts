/**
 * Recherche d'adresse par Google Places (API « New »), appelée depuis le
 * serveur pour que la clé ne quitte jamais Vercel. Sans GOOGLE_MAPS_API_KEY,
 * les champs d'adresse restent des champs simples.
 * Une session (jeton choisi par le navigateur) regroupe les frappes et le
 * choix final en une seule recherche facturée.
 */
import { z } from "zod";
import { parsePlaceAddress, type PlaceAddress } from "../domain/address";

const API = "https://places.googleapis.com/v1";
const REGIONS = ["be", "fr", "lu", "nl", "de"];

const key = () => (process.env.GOOGLE_MAPS_API_KEY || "").trim();
export const placesEnabled = () => key() !== "";

/**
 * Langue des suggestions et des noms de commune : celle du client (constat 35,
 * un client néerlandophone lit « Gent », pas « Gand »). Français par défaut.
 */
export const placesLanguage = (lang: string | undefined) =>
  lang === "nl" || lang === "en" ? lang : "fr";

export type PlaceSuggestion = { id: string; main: string; secondary: string };

const label = z.object({ text: z.string() });
/** Suggestions de Places « autocomplete » ; seuls les champs lus sont décrits. */
const suggestionsSchema = z.array(
  z.object({
    placePrediction: z
      .object({
        placeId: z.string().default(""),
        text: label.optional(),
        structuredFormat: z.object({ mainText: label.optional(), secondaryText: label.optional() }).optional(),
      })
      .optional(),
  }),
);
/** Réponse d'« autocomplete » : sans suggestion, Places renvoie un objet vide. */
const autocompleteSchema = z.object({ suggestions: suggestionsSchema.optional() });

async function call(url: string, init: RequestInit, fieldMask?: string) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "X-Goog-Api-Key": key(),
  });
  if (fieldMask) headers.set("X-Goog-FieldMask", fieldMask);
  const res = await fetch(url, {
    ...init,
    headers,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    console.error("[places]", res.status, (await res.text()).slice(0, 300));
    throw Error("Recherche d'adresse indisponible.");
  }
  return res.json();
}

export async function suggestAddresses(
  input: string,
  session: string,
  /** Pays choisi dans le formulaire (code ISO) : les suggestions s'y limitent. */
  region = "",
  lang = "fr",
): Promise<PlaceSuggestion[]> {
  const q = input.trim().slice(0, 150);
  if (!placesEnabled() || q.length < 3) return [];
  const data = await call(`${API}/places:autocomplete`, {
    method: "POST",
    body: JSON.stringify({
      input: q,
      sessionToken: session,
      languageCode: placesLanguage(lang),
      includedRegionCodes: REGIONS.includes(region) ? [region] : REGIONS,
      regionCode: REGIONS.includes(region) ? region : "be",
    }),
  });
  return (autocompleteSchema.parse(data).suggestions ?? [])
    .flatMap((s) => (s.placePrediction?.placeId ? [s.placePrediction] : []))
    .slice(0, 5)
    .map((p) => ({
      id: p.placeId,
      main: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
      secondary: p.structuredFormat?.secondaryText?.text ?? "",
    }));
}

export async function placeAddress(
  id: string,
  session: string,
  lang = "fr",
): Promise<PlaceAddress> {
  if (!placesEnabled()) throw Error("Recherche d'adresse indisponible.");
  if (!/^[\w-]{10,300}$/.test(id)) throw Error("Adresse inconnue.");
  const qs = new URLSearchParams({
    languageCode: placesLanguage(lang),
    sessionToken: session,
  });
  const data = await call(
    `${API}/places/${id}?${qs}`,
    { method: "GET" },
    "addressComponents,formattedAddress",
  );
  return parsePlaceAddress(data);
}
