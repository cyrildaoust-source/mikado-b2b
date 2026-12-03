/**
 * Numéros de TVA : forme et clé de contrôle, sans appel réseau. Un numéro
 * belge s'écrit BE suivi de dix chiffres ; les deux derniers valent
 * 97 moins le reste des huit premiers divisés par 97.
 */
const EU = new Set([
  "AT",
  "BE",
  "BG",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "EL",
  "ES",
  "FI",
  "FR",
  "HR",
  "HU",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
  "XI",
]);

export type VatNumber = { country: string; number: string; display: string };

/** Numéro lisible ou null. « 0123.456.749 » se lit comme un numéro belge. */
export function parseVat(raw: string | null | undefined): VatNumber | null {
  let v = (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^\d{9,10}$/.test(v)) v = `BE${v}`;
  const country = v.slice(0, 2);
  let number = v.slice(2);
  if (!EU.has(country) || !/^[A-Z0-9]{2,13}$/.test(number)) return null;
  if (country === "BE") {
    if (/^\d{9}$/.test(number)) number = `0${number}`;
    if (!/^[01]\d{9}$/.test(number)) return null;
    const head = Number(number.slice(0, 8));
    if (97 - (head % 97) !== Number(number.slice(8))) return null;
  }
  return { country, number, display: `${country}${number}` };
}
