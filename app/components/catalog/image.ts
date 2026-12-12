/** Demande au CDN Shopify une image à la bonne largeur ; laisse les autres adresses intactes. */
/**
 * La même image en plusieurs largeurs : le navigateur prend la plus petite qui
 * suffit à l'écran (un téléphone ou un écran ordinaire ne télécharge pas la
 * version prévue pour un grand écran haute densité).
 */
export function widths(url: string, list: number[]) {
  const set = list.map((w) => `${sized(url, w)} ${w}w`).join(", ");
  // Adresse hors CDN Shopify : une seule taille existe.
  return sized(url, list[0]) === url ? undefined : set;
}

export function sized(url: string, width: number) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.hostname !== "cdn.shopify.com") return url;
    u.searchParams.set("width", String(width));
    return u.toString();
  } catch {
    return url;
  }
}
