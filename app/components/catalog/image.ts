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
  if (!onShopifyCdn(url)) return undefined;
  return list.map((w) => `${sized(url, w)} ${w}w`).join(", ");
}

export function sized(url: string, width: number) {
  const u = shopifyCdnUrl(url);
  if (!u) return url;
  u.searchParams.set("width", String(width));
  return u.toString();
}
