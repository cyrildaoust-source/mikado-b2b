/**
 * Petites mises en forme partagées, sans dépendance (14/12/2026). Elles
 * vivaient dans quote.ts, qui charge aussi zod : le menu et la page
 * d'accueil en avaient besoin, et chaque page recevait les 26 Ko de zod.
 * quote.ts les réexporte : les imports existants restent valables.
 */

/** « Fauteuil / Chêne » → « Fauteuil - Chêne », sans « Default Title ». */
export function dashed(name: string): string {
  const out = name
    .replace(/\s+\/\s+/g, " - ")
    .replace(/\s+-\s+Default Title\s*$/i, "");
  return out.trim() || name;
}

export const money = (c: number) =>
  new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" }).format(
    c / 100,
  );
