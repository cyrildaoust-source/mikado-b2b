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
  defaults: ReadonlyMap<string, string>,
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
  const fallback = defaults.get(product.vendor)?.trim();
  if (fallback)
    return {
      kind: "brand",
      text: fallback,
      vendor: product.vendor,
      setOn: null,
    };
  return { kind: "unknown" };
}

/** Demande d'un délai ferme à Mikado Deco, pour la finition et la quantité choisies. */
export function leadRequest(title: string, sku: string, qty: number) {
  const ref = sku ? ` (réf. ${sku})` : "";
  return `mailto:shop@mikadodeco.be?subject=${encodeURIComponent(
    `Délai · ${title}`,
  )}&body=${encodeURIComponent(
    `Bonjour,\n\nPouvez-vous me confirmer le délai pour ${qty} × ${title}${ref}, livré sur chantier ?\n\nMerci.`,
  )}`;
}
