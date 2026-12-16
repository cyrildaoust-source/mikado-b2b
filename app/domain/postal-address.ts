export type Address = {
  street: string;
  box: string;
  postalCode: string;
  city: string;
  country: string;
};

export const COUNTRIES: [code: string, name: string, postalExample: string, dialCode: string][] = [
  ["BE", "Belgique", "1180", "+32"],
  ["FR", "France", "75001", "+33"],
  ["LU", "Luxembourg", "1611", "+352"],
  ["NL", "Pays-Bas", "1017 AB", "+31"],
  ["DE", "Allemagne", "10115", "+49"],
  ["CH", "Suisse", "1201", "+41"],
  ["GB", "Royaume-Uni", "SW1A 1AA", "+44"],
  ["IT", "Italie", "00186", "+39"],
  ["ES", "Espagne", "28001", "+34"],
];

export const countryName = (code: string) =>
  COUNTRIES.find(([c]) => c === code)?.[1] ?? code;

export const dialCode = (country: string) =>
  COUNTRIES.find(([code]) => code === country)?.[3];

export function postalCodeInput(country: string) {
  const placeholder = COUNTRIES.find(([code]) => code === country)?.[2];

  return {
    placeholder,
    inputMode: placeholder && /^\d+$/.test(placeholder) ? "numeric" : "text",
  } as const;
}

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

export function normalizePostalCode(country: string, raw: string) {
  let v = raw.trim().toUpperCase();
  v = v.replace(new RegExp(`^${country}[- ]?`), "");
  if (country === "NL") v = v.replace(/^(\d{4})\s*([A-Z]{2})$/, "$1 $2");
  return v;
}

export function boxNumber(box: string) {
  return box.trim().replace(/^(?:bte|boîte|boite|bus|bt)\.?\s*/i, "").trim();
}

export function addressComplete(a: Address) {
  return Boolean(a.street && a.postalCode && a.city);
}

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
