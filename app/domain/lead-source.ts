import { brandOverride, type BrandOverrideColumn } from "./brand-page";
export type LeadInfo =
  | { kind: "product"; text: string }
  | { kind: "brand"; text: string; vendor: string; setOn: string | null }
  | { kind: "unknown" };

export function leadInfo(
  product: { vendor: string; leadTime?: string | null },
  brand: { leadTime: BrandOverrideColumn; updatedAt: Date } | null,
  defaults: Readonly<Record<string, string>>,
): LeadInfo {
  const own = product.leadTime?.trim();
  if (own) return { kind: "product", text: own };
  const set = brandOverride(brand?.leadTime);
  if (set.kind === "removed") return { kind: "unknown" };
  if (set.kind === "set")
    return {
      kind: "brand",
      text: set.value,
      vendor: product.vendor,
      setOn: brand!.updatedAt.toISOString(),
    };
  const fallback = (Object.hasOwn(defaults, product.vendor) ? defaults[product.vendor] : undefined)?.trim();
  if (fallback)
    return {
      kind: "brand",
      text: fallback,
      vendor: product.vendor,
      setOn: null,
    };
  return { kind: "unknown" };
}
