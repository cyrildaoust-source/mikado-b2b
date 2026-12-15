// Constat 11 : délai affiché sur une fiche, avec sa source. Le délai de la
// fiche (métachamp) d'abord ; à défaut, le délai habituel de la marque comme
// estimation de secours, daté quand Mikado Deco l'a réglé ; sinon « À
// confirmer ». Fonction pure.

export type LeadInfo =
  | { kind: "product"; text: string }
  | { kind: "brand"; text: string; vendor: string; setOn: string | null }
  | { kind: "unknown" };

export function leadInfo(
  product: { vendor: string; leadTime?: string | null },
  brand: { leadTime: string | null; updatedAt: Date } | null,
  defaults: Readonly<Record<string, string>>,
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
