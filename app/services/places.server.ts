import { fromPlaceComponents, type PlaceComponent } from "../domain/address";

/**
 * Recherche d'adresse par Google Places (API New), appelée depuis le serveur :
 * la clé ne part jamais dans le navigateur. Sans GOOGLE_PLACES_API_KEY, la
 * recherche est éteinte et l'adresse se saisit à la main.
 *
 * Coût : les suggestions d'une même recherche partagent un jeton de session et
 * ne sont facturées qu'avec le détail de l'adresse choisie.
 */

const BASE = "https://places.googleapis.com/v1";
/** Pays proposés : Belgique et voisins. */
const REGIONS = ["be", "fr", "lu", "nl", "de"];

export const placesEnabled = () => Boolean(process.env.GOOGLE_PLACES_API_KEY);

export type Suggestion = { id: string; main: string; secondary: string };

type Fetch = typeof fetch;

function headers(fieldMask?: string) {
  return {
    "Content-Type": "application/json",
    "X-Goog-Api-Key": process.env.GOOGLE_PLACES_API_KEY || "",
    ...(fieldMask ? { "X-Goog-FieldMask": fieldMask } : {}),
  };
}

export async function suggestAddresses(
  input: string,
  session: string,
  f: Fetch = fetch,
): Promise<Suggestion[]> {
  if (!placesEnabled()) return [];
  const res = await f(`${BASE}/places:autocomplete`, {
    method: "POST",
    headers: headers(
      "suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat",
    ),
    body: JSON.stringify({
      input,
      sessionToken: session,
      languageCode: "fr",
      regionCode: "be",
      includedRegionCodes: REGIONS,
      // Adresses, pas les commerces ni les lieux.
      includedPrimaryTypes: ["street_address", "premise", "subpremise", "route"],
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw Error(`Google Places ${res.status}`);
  const data = (await res.json()) as {
    suggestions?: {
      placePrediction?: {
        placeId?: string;
        structuredFormat?: {
          mainText?: { text?: string };
          secondaryText?: { text?: string };
        };
      };
    }[];
  };
  return (data.suggestions || []).flatMap(({ placePrediction: p }) =>
    p?.placeId
      ? [
          {
            id: p.placeId,
            main: p.structuredFormat?.mainText?.text || "",
            secondary: p.structuredFormat?.secondaryText?.text || "",
          },
        ]
      : [],
  );
}

export async function addressDetails(
  placeId: string,
  session: string,
  f: Fetch = fetch,
) {
  if (!placesEnabled() || !/^[\w-]{10,300}$/.test(placeId)) return null;
  const url = new URL(`${BASE}/places/${encodeURIComponent(placeId)}`);
  url.searchParams.set("languageCode", "fr");
  url.searchParams.set("sessionToken", session);
  const res = await f(url, {
    headers: headers("id,addressComponents"),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw Error(`Google Places ${res.status}`);
  const data = (await res.json()) as {
    id?: string;
    addressComponents?: PlaceComponent[];
  };
  return {
    placeId: data.id || placeId,
    ...fromPlaceComponents(data.addressComponents || []),
  };
}
