import list from "../data/postcodes-be.json";

const byCode = new Map<string, string[]>();
for (const [code, city] of list as [string, string][])
  byCode.set(code, [...(byCode.get(code) || []), city]);

export function citiesFor(postalCode: string): string[] {
  return byCode.get(postalCode.trim()) || [];
}
