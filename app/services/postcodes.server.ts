import list from "../data/postcodes-be.json";

/**
 * Codes postaux belges et communes (liste bpost, reprise du jeu
 * github.com/jief/zipcode-belgium) : le code postal propose la commune, sans
 * clé Google. Une commune a parfois plusieurs localités sous le même code.
 */
const byCode = new Map<string, string[]>();
// SAFETY: la liste embarquée est faite de paires [code, ville].
for (const [code, city] of list as [string, string][])
  byCode.set(code, [...(byCode.get(code) || []), city]);

export function citiesFor(postalCode: string): string[] {
  return byCode.get(postalCode.trim()) || [];
}
