function shopifyCdnUrl(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "cdn.shopify.com" ? u : null;
  } catch {
    return null;
  }
}

export function onShopifyCdn(url: string) {
  return shopifyCdnUrl(url) !== null;
}

export function widths(url: string, list: number[]) {
  const u = shopifyCdnUrl(url);
  if (!u) return undefined;
  return list.map((w) => `${withWidth(u, w)} ${w}w`).join(", ");
}

export function sized(url: string, width: number) {
  const u = shopifyCdnUrl(url);
  return u ? withWidth(u, width) : url;
}

// L'URL est locale à la photo. Réutiliser le même objet pour toutes ses tailles.
function withWidth(u: URL, width: number) {
  u.searchParams.set("width", String(width));
  return u.toString();
}
