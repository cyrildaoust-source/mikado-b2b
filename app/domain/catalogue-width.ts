import { jeton } from "../design/jetons";

export const CATALOGUE_WIDTH_COOKIE = "mikado-catalogue";
export const CATALOGUE_MIN = parseFloat(jeton("--taille-300"));
export const QUOTE_MIN = parseFloat(jeton("--taille-520"));

export function catalogueKeyDelta(key: string, shiftKey: boolean): number {
  const step = shiftKey ? 128 : 32;

  return key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0;
}

export function defaultCatalogueWidth(viewport: number): number {
  const preferred = viewport * parseFloat(jeton("--taille-33vw")) / 100;

  return Math.min(parseFloat(jeton("--taille-640")), Math.max(parseFloat(jeton("--taille-340")), preferred));
}

/** Largeur gardée (px), ou null : largeur par défaut de la feuille de style. */
export function readCatalogueWidth(cookie: string | null | undefined): number | null {
  if (!cookie) return null;
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${CATALOGUE_WIDTH_COOKIE}=(\\d{3,4})(?:;|$)`));

  if (!m) return null;
  const px = Number(m[1]);

  return px >= CATALOGUE_MIN && px <= 3000 ? px : null;
}

/** Cookie à poser côté navigateur ; null l'efface (retour à la largeur par défaut). */
export function catalogueWidthCookie(px: number | null): string {
  const base = `${CATALOGUE_WIDTH_COOKIE}=${px ?? ""}; Path=/app; SameSite=Lax`;

  return px === null ? `${base}; Max-Age=0` : `${base}; Max-Age=31536000`;
}
