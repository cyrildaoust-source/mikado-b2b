export function widths(url: string, list: number[]) {
  const set = list.map((w) => `${sized(url, w)} ${w}w`).join(", ");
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
