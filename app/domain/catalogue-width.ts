/**
 * Largeur du catalogue à côté du devis (Cyril, 14/12/2026) : l'architecte
 * déplace la séparation entre les deux volets pour donner plus de place aux
 * photos ou au devis. Le choix est gardé dans un cookie, lu par le serveur :
 * la page s'affiche directement à la bonne largeur, sans saut au chargement.
 */
export const CATALOGUE_WIDTH_COOKIE = "mikado-catalogue";
/** Le catalogue garde au moins deux cartes lisibles. */
export const CATALOGUE_MIN = 300;
/** Le devis garde au moins ses champs et ses boutons sur une ligne. */
export const QUOTE_MIN = 520;
/** Pas des flèches du clavier, et avec Maj. */
export const CATALOGUE_STEP = 32;
export const CATALOGUE_BIG_STEP = 128;

/** Largeur gardée (px), ou null : largeur par défaut de la feuille de style. */
export function readCatalogueWidth(cookie: string | null | undefined): number | null {
  if (!cookie) return null;
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${CATALOGUE_WIDTH_COOKIE}=(\\d{3,4})(?:;|$)`));
  if (!m) return null;
  const px = Number(m[1]);
  return px >= CATALOGUE_MIN && px <= 3000 ? px : null;
}

/** Largeur bornée : le catalogue entre son minimum et ce que le devis lui laisse. */
export function clampCatalogueWidth(px: number, workspace: number): number {
  const { min, max } = catalogueBounds(workspace);
  return Math.round(Math.min(Math.max(px, min), max));
}

/** Cookie à poser côté navigateur ; null l'efface (retour à la largeur par défaut). */
export function catalogueWidthCookie(px: number | null): string {
  const base = `${CATALOGUE_WIDTH_COOKIE}=${px ?? ""}; Path=/app; SameSite=Lax`;
  return px === null ? `${base}; Max-Age=0` : `${base}; Max-Age=31536000`;
}

/** Largeur permise au catalogue, en pixels. */
export type CatalogueBounds = { min: number; max: number };

/** Bornes du catalogue pour une largeur d'espace de travail donnée. */
export function catalogueBounds(workspace: number): CatalogueBounds {
  return { min: CATALOGUE_MIN, max: Math.max(CATALOGUE_MIN, workspace - QUOTE_MIN) };
}

/**
 * Pendant le glissé, au-delà d'une borne, la séparation résiste au lieu de
 * s'arrêter net : elle avance de moins en moins, jamais plus de `limit` px.
 * Au lâcher, elle revient à la borne.
 */
export function rubberBand(px: number, min: number, max: number, limit = 48): number {
  const pull = (over: number) => limit * (1 - 1 / ((over * 0.55) / limit + 1));
  if (px < min) return min - pull(min - px);
  if (px > max) return max + pull(px - max);
  return px;
}
