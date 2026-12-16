// Les filtres du navigateur restent indépendants des règles de classement des produits.
export type Universe = "mobilier" | "luminaires" | "objets";

export const UNIVERSES: Universe[] = ["mobilier", "luminaires", "objets"];

export const UNIVERSE_LABELS: Record<Universe, string> = {
  mobilier: "Mobilier",
  luminaires: "Luminaires",
  objets: "Objets",
};

export const universeOf = (v: string | null | undefined): Universe | undefined =>
  UNIVERSES.find((u) => u === v);

export function foldType(type: string) {
  return type
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/œ/gi, "oe")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .trim();
}

export function keywordMatch(name: string, keywords: string[] | undefined, find: string) {
  const f = foldType(find);
  if (!f || foldType(name).includes(f)) return "";
  return (keywords || []).find((k) => foldType(k).includes(f)) ?? null;
}
