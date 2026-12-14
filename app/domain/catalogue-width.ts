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
  const max = Math.max(CATALOGUE_MIN, workspace - QUOTE_MIN);
  return Math.round(Math.min(Math.max(px, CATALOGUE_MIN), max));
}

/** Cookie à poser côté navigateur ; null l'efface (retour à la largeur par défaut). */
export function catalogueWidthCookie(px: number | null): string {
  const base = `${CATALOGUE_WIDTH_COOKIE}=${px ?? ""}; Path=/app; SameSite=Lax`;
  return px === null ? `${base}; Max-Age=0` : `${base}; Max-Age=31536000`;
}
