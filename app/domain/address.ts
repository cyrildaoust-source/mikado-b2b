/**
 * Adresse du cabinet (Cyril, 02/12/2026) : rue et numéro, boîte, code postal,
 * commune et pays, en champs séparés. Elle se remplit par la recherche Google
 * ou à la main ; le code postal belge propose la commune.
 */

export type Address = {
  street: string;
  box: string;
  postalCode: string;
  city: string;
  country: string;
};

/** Pays proposés, la Belgique d'abord. */
export const COUNTRIES: [code: string, name: string][] = [
  ["BE", "Belgique"],
  ["FR", "France"],
  ["LU", "Luxembourg"],
  ["NL", "Pays-Bas"],
  ["DE", "Allemagne"],
  ["CH", "Suisse"],
  ["GB", "Royaume-Uni"],
  ["IT", "Italie"],
  ["ES", "Espagne"],
];

export const countryName = (code: string) =>
  COUNTRIES.find(([c]) => c === code)?.[1] ?? code;

/** Format du code postal par pays ; un pays hors liste n'est pas contrôlé. */
const POSTAL: Record<string, RegExp> = {
  BE: /^[1-9]\d{3}$/,
  LU: /^\d{4}$/,
  NL: /^\d{4} ?[A-Z]{2}$/,
  FR: /^\d{5}$/,
  DE: /^\d{5}$/,
  CH: /^\d{4}$/,
  IT: /^\d{5}$/,
  ES: /^\d{5}$/,
};

export function postalCodeValid(country: string, code: string) {
  const re = POSTAL[country];
  return re ? re.test(code) : code.length > 0;
}

/** Normalise un code postal saisi : « l-1234 » → « 1234 », « 1234ab » → « 1234 AB ». */
export function normalizePostalCode(country: string, raw: string) {
  let v = raw.trim().toUpperCase();
  v = v.replace(new RegExp(`^${country}[- ]?`), "");
  if (country === "NL") v = v.replace(/^(\d{4})\s*([A-Z]{2})$/, "$1 $2");
  return v;
}

/** Adresse complète : rue, code postal et commune. */
export function addressComplete(a: Address) {
  return Boolean(a.street && a.postalCode && a.city);
}

/**
 * Adresse imprimée sur la proposition, sur deux lignes (trois hors Belgique) :
 * « Avenue Brugmann 12, bte 3 » puis « 1180 Uccle ».
 */
export function formatAddress(a: Address) {
  if (!addressComplete(a)) return "";
  return [
    a.box ? `${a.street}, bte ${a.box}` : a.street,
    `${a.postalCode} ${a.city}`,
    a.country && a.country !== "BE" ? countryName(a.country) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const COUNTRY_WORDS: Record<string, string> = {
  belgique: "BE",
  belgium: "BE",
  belgie: "BE",
  "belgië": "BE",
  france: "FR",
  luxembourg: "LU",
  "pays-bas": "NL",
  nederland: "NL",
};

/**
 * Découpe une ancienne adresse libre (avant le 02/12/2026) en champs. Rend null
 * si elle ne se lit pas avec certitude : l'architecte la ressaisit.
 */
export function parseLegacyAddress(text: string): Address | null {
  let parts = text
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
  let country = "BE";
  const last = parts.at(-1)?.toLowerCase();
  if (last && COUNTRY_WORDS[last]) {
    country = COUNTRY_WORDS[last];
    parts = parts.slice(0, -1);
  }
  const cityPart = parts.at(-1);
  const m = cityPart?.match(/^(?:(?:B|BE|L|F)[- ])?(\d{4,5})\s+(.+)$/i);
  if (!m || parts.length < 2) return null;
  let street = parts.slice(0, -1).join(", ");
  let box = "";
  const b = street.match(/^(.*?)[,\s]+(?:bte|boîte|boite|bus|bt)\.?\s*([\w/-]+)$/i);
  if (b) [street, box] = [b[1].trim(), b[2]];
  if (!/\d/.test(street)) return null;
  if (m[1].length === 5 && country === "BE") country = "FR";
  return { street, box, postalCode: m[1], city: m[2].trim(), country };
}

/** Composant d'adresse rendu par Google Places (API New). */
export type PlaceComponent = {
  longText?: string;
  shortText?: string;
  types?: string[];
};

/**
 * Champs d'adresse depuis les composants Google. En Belgique, en France et aux
 * Pays-Bas, le numéro suit la rue (« Avenue Brugmann 12 »).
 */
export function fromPlaceComponents(components: PlaceComponent[]): Address & {
  complete: boolean;
} {
  const get = (type: string, short = false) => {
    const c = components.find((x) => x.types?.includes(type));
    return (short ? c?.shortText : c?.longText) || "";
  };
  const route = get("route");
  const number = get("street_number");
  const country = get("country", true).toUpperCase() || "BE";
  const numberFirst = ["GB", "US", "CA", "AU", "IE"].includes(country);
  const street = [numberFirst ? number : route, numberFirst ? route : number]
    .filter(Boolean)
    .join(" ");
  const city =
    get("locality") ||
    get("postal_town") ||
    get("sublocality_level_1") ||
    get("administrative_area_level_3");
  const out = {
    street,
    box: get("subpremise"),
    postalCode: get("postal_code"),
    city,
    country,
  };
  return { ...out, complete: Boolean(route && number && out.postalCode && city) };
}

/**
 * Numéro de TVA : préfixe pays et chiffres. Un numéro belge (BE0… ou BE1…,
 * dix chiffres) doit passer le contrôle modulo 97 ; les autres pays ne sont
 * contrôlés que sur la forme.
 */
export function vatProblem(vat: string): string | null {
  if (!vat) return null;
  if (/^\d{9,10}$/.test(vat)) vat = `BE${vat.padStart(10, "0")}`;
  const m = vat.match(/^([A-Z]{2})([0-9A-Z+*]{2,13})$/);
  if (!m) return "Numéro de TVA : deux lettres de pays puis le numéro, par exemple BE0123456789.";
  if (m[1] !== "BE") return null;
  const digits = m[2].length === 9 ? `0${m[2]}` : m[2];
  if (!/^[01]\d{9}$/.test(digits))
    return "Numéro de TVA belge : BE suivi de dix chiffres, commençant par 0 ou 1.";
  const base = Number(digits.slice(0, 8));
  if (97 - (base % 97) !== Number(digits.slice(8)))
    return "Ce numéro de TVA belge n'existe pas : vérifiez les chiffres.";
  return null;
}

/** TVA écrite comme la Banque-Carrefour : « BE0403170701 ». */
export function normalizeVat(raw: string) {
  const v = raw.toUpperCase().replace(/[\s.\-]/g, "");
  if (/^\d{9,10}$/.test(v)) return `BE${v.padStart(10, "0")}`;
  if (/^BE\d{9}$/.test(v)) return `BE0${v.slice(2)}`;
  return v;
}
