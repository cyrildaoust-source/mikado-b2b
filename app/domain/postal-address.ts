/**
 * Adresse postale en champs (Cyril, 04/12/2026) : rue et numéro, boîte, code
 * postal, commune et pays (Belgique par défaut), comme elle se doit d'être
 * encodée. Le code postal belge propose sa commune (liste bpost).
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
const POSTAL: ReadonlyMap<string, RegExp> = new Map(Object.entries({
  BE: /^[1-9]\d{3}$/,
  LU: /^\d{4}$/,
  NL: /^\d{4} ?[A-Z]{2}$/,
  FR: /^\d{5}$/,
  DE: /^\d{5}$/,
  CH: /^\d{4}$/,
  IT: /^\d{5}$/,
  ES: /^\d{5}$/,
}));

export function postalCodeValid(country: string, code: string) {
  const re = POSTAL.get(country);
  return re ? re.test(code) : code.length > 0;
}

/** Normalise un code postal saisi : « l-1234 » → « 1234 », « 1234ab » → « 1234 AB ». */
export function normalizePostalCode(country: string, raw: string) {
  let v = raw.trim().toUpperCase();
  v = v.replace(new RegExp(`^${country}[- ]?`), "");
  if (country === "NL") v = v.replace(/^(\d{4})\s*([A-Z]{2})$/, "$1 $2");
  return v;
}

/**
 * Numéro de boîte sans son libellé : « bte 3 », « Boîte 3 » ou « bus 3 »
 * saisis dans la case Boîte donnent « 3 », pour ne pas imprimer « bte bte 3 ».
 */
export function boxNumber(box: string) {
  return box.trim().replace(/^(?:bte|boîte|boite|bus|bt)\.?\s*/i, "").trim();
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
    boxNumber(a.box) ? `${a.street}, bte ${boxNumber(a.box)}` : a.street,
    `${a.postalCode} ${a.city}`,
    a.country && a.country !== "BE" ? countryName(a.country) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const COUNTRY_WORDS: ReadonlyMap<string, string> = new Map(Object.entries({
  belgique: "BE",
  belgium: "BE",
  belgie: "BE",
  "belgië": "BE",
  france: "FR",
  luxembourg: "LU",
  "pays-bas": "NL",
  nederland: "NL",
}));

/**
 * Découpe une ancienne adresse libre (avant le 04/12/2026, ou lue à l'inscription) en champs. Rend null
 * si elle ne se lit pas avec certitude : l'architecte la ressaisit.
 */
export function parseLegacyAddress(text: string): Address | null {
  let parts = text
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
  let country = "BE";
  const last = parts.at(-1)?.toLowerCase();
  const named = last ? COUNTRY_WORDS.get(last) : undefined;
  if (named) {
    country = named;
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
