const PHOTO_FICHE = "fiche-photo";

export function nommerPhoto(e: { currentTarget: Element }) {
  document
    .querySelectorAll<HTMLElement>(".catalogue-photo img[style*='view-transition-name']")
    .forEach((img) => img.style.removeProperty("view-transition-name"));
  const img = e.currentTarget.querySelector<HTMLImageElement>(".catalogue-photo img");
  img?.style.setProperty("view-transition-name", PHOTO_FICHE);
  // La taille que la carte a vraiment chargée (300, 450 ou 600 px selon
  // l'écran) : la fiche la reprend comme photo d'attente, déjà en cache.
  photoCarte = img?.complete && img.naturalWidth > 0 ? img.currentSrc : null;
}

let photoCarte: string | null = null;
const sansTaille = (url: string) => {
  try {
    const u = new URL(url, "http://x");
    u.searchParams.delete("width");
    return u.toString();
  } catch {
    return url;
  }
};
/** Photo de la carte d'où l'on vient, si c'est la même image que `url`. */
export function photoDeCarte(url: string | undefined): string | null {
  if (!url || !photoCarte) return null;
  return sansTaille(photoCarte) === sansTaille(url) ? photoCarte : null;
}
