import type { BrandRow } from "./brand-page";

export function listedBrands(vendors: string[], settings: BrandRow[], admin: boolean) {
  const hidden = new Set(settings.filter((r) => !r.visible).map((r) => r.vendor));
  const names = new Set(vendors);
  if (admin) for (const r of settings) names.add(r.vendor);
  return [...names]
    .filter((v) => v && v !== "Mikado Deco" && (admin || !hidden.has(v)))
    .sort((a, b) => a.localeCompare(b, "fr"));
}
