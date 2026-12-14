export type LeadInfo =
  | { kind: "product"; text: string }
  | { kind: "brand"; text: string; vendor: string; setOn: string | null }
  | { kind: "unknown" };

export function leadInfo(
  product: { vendor: string; leadTime?: string | null },
  brand: { leadTime: string | null; updatedAt: Date } | null,
  defaults: Record<string, string>,
): LeadInfo {
  const own = product.leadTime?.trim();
  if (own) return { kind: "product", text: own };
  const set = brand?.leadTime?.trim();
  if (set)
    return {
      kind: "brand",
      text: set,
      vendor: product.vendor,
      setOn: brand!.updatedAt.toISOString(),
    };
  const fallback = defaults[product.vendor]?.trim();
  if (fallback)
    return {
      kind: "brand",
      text: fallback,
      vendor: product.vendor,
      setOn: null,
    };
  return { kind: "unknown" };
}

export function leadRequest(title: string, sku: string, qty: number) {
  const ref = sku ? ` (réf. ${sku})` : "";
  return `mailto:shop@mikadodeco.be?subject=${encodeURIComponent(
    `Délai · ${title}`,
  )}&body=${encodeURIComponent(
    `Bonjour,\n\nPouvez-vous me confirmer le délai pour ${qty} × ${title}${ref}, livré sur chantier ?\n\nMerci.`,
  )}`;
}
