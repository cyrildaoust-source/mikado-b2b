import list from "../data/postcodes-be.json";

const byCode = new Map<string, string[]>();
const knownCities = new Set<string>();
const cityKey = (name: string) => name.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// SAFETY: la liste embarquée est faite de paires [code, ville].
for (const [code, city] of list as [string, string][]) {
  byCode.set(code, [...(byCode.get(code) || []), city]);
  knownCities.add(cityKey(city));
}

export function citiesFor(postalCode: string): string[] {
  return byCode.get(postalCode.trim()) || [];
}

/** Une autre langue peut donner un nom absent de la liste (Ukkel pour Uccle). */
export function cityConflicts(postalCode: string, city: string) {
  const key = cityKey(city);
  return knownCities.has(key) && !citiesFor(postalCode).some((name) => cityKey(name) === key);
}
