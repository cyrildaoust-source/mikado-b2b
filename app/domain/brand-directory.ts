import logos from "../data/brand-logos.json";
import { fold } from "./search-fold";
import type { BrandRow } from "./brand-page";

// La table d’images ne décide jamais de la liste des fournisseurs.
const marks = new Map(Object.entries(logos).map(([name, slug]) => [fold(name), slug]));

export function defaultBrandLogo(vendor: string) {
  const slug = marks.get(fold(vendor));
  return slug ? `/marques/${slug}.png` : null;
}

export function listedBrands(vendors: string[], settings: BrandRow[], admin: boolean) {
  const hidden = new Set(settings.filter((r) => !r.visible).map((r) => r.vendor));
  const names = new Set(vendors);
  if (admin) for (const r of settings) names.add(r.vendor);
  return [...names]
    .filter((v) => v && v !== "Mikado Deco" && (admin || !hidden.has(v)))
    .sort((a, b) => a.localeCompare(b, "fr"));
}
