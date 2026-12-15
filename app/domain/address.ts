/**
 * Adresse choisie dans la recherche Google, découpée comme les champs du devis
 * et de Mon bureau (rue et numéro, code postal, commune, pays).
 */
export type PlaceAddress = {
  address1: string;
  zip: string;
  city: string;
  countryCode: string;
  country: string;
};

type Component = { longText?: string; shortText?: string; types?: string[] };

export function parsePlaceAddress(place: {
  addressComponents?: Component[];
  formattedAddress?: string;
}): PlaceAddress {
  const parts = place.addressComponents ?? [];
  const get = (type: string, short = false) => {
    const c = parts.find((p) => p.types?.includes(type));
    return ((short ? c?.shortText : c?.longText) ?? "").trim();
  };
  const route = get("route");
  const number = get("street_number");
  const premise = get("premise");
  // Belgique, France, Pays-Bas… : « Rue de la Station 12 » ; la France écrit
  // le numéro devant (« 12 Rue de Rivoli »).
  const countryCode = get("country", true).toUpperCase();
  const street = route
    ? countryCode === "FR"
      ? [number, route].filter(Boolean).join(" ")
      : [route, number].filter(Boolean).join(" ")
    : premise;
  const city =
    get("locality") || get("postal_town") || get("sublocality") || get("administrative_area_level_2");
  return {
    address1: street || (place.formattedAddress ?? "").split(",")[0].trim(),
    zip: get("postal_code"),
    city,
    countryCode,
    country: get("country"),
  };
}

/**
 * Suggestion choisie (constat 35) : code postal et commune ne remplacent pas
 * ce que la personne a déjà saisi ; ils remplissent seulement les champs vides.
 */
export function fillEmpty(
  current: { zip: string; city: string },
  picked: Pick<PlaceAddress, "zip" | "city">,
) {
  return {
    zip: current.zip.trim() ? current.zip : picked.zip,
    city: current.city.trim() ? current.city : picked.city,
  };
}
