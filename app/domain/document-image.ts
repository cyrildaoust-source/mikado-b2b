export function documentImage(src: string | undefined | null): string {
  if (!src) return "";
  if (/^data:image\/(png|jpeg|webp|svg\+xml)[;,]/.test(src)) return src;
  try {
    const u = new URL(src);
    return u.protocol === "https:" && u.hostname === "cdn.shopify.com" ? src : "";
  } catch {
    return "";
  }
}
