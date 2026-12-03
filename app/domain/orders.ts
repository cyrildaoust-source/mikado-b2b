import { services, selectedLines, type Line, type QuoteState } from "./quote";

/**
 * Commandes d'un projet par marque (Cyril, 02/12/2026). Shopify confirme la
 * commande du client et tient le stock ; Mikado Deco coche ici ce qu'il a
 * commandé chez chaque marque et ce qui est arrivé au magasin.
 */

/** Marque d'une ligne saisie à la main, sans fiche du catalogue. */
export const NO_BRAND = "Sans marque";

export type BrandStep = "todo" | "ordered" | "arrived";
export type ProjectStep = "todo" | "partial" | "ordered" | "arrived" | "delivered";

export type OrderLine = { name: string; sku: string; qty: number };

export type BrandOrderView = {
  vendor: string;
  lines: OrderLine[];
  orderedAt: string | null;
  reference: string;
  arrivedAt: string | null;
};

/** Marchandise retenue : produits choisis et leurs options, sans prestations ni livraison. */
export function goods(s: QuoteState): Line[] {
  const service = new Set(services(s).map((e) => e.id));
  return selectedLines(s).filter((l) => !l.deliveryFee && !service.has(l.id));
}

/** Lignes groupées par marque, dans l'ordre du devis. */
export function linesByBrand(
  lines: Line[],
  vendorOf: (l: Line) => string | undefined,
) {
  const out = new Map<string, OrderLine[]>();
  for (const l of lines) {
    const v = (vendorOf(l) || "").trim() || NO_BRAND;
    const list = out.get(v) ?? [];
    list.push({ name: l.name, sku: l.sku, qty: l.qty });
    out.set(v, list);
  }
  return out;
}

export function brandStep(b: { orderedAt: unknown; arrivedAt: unknown }): BrandStep {
  if (b.arrivedAt) return "arrived";
  if (b.orderedAt) return "ordered";
  return "todo";
}

/** Où en est le projet, pour l'architecte et le client. */
export function projectProgress(
  brands: { orderedAt: unknown; arrivedAt: unknown }[],
  deliveredAt: unknown,
) {
  const total = brands.length;
  const ordered = brands.filter((b) => b.orderedAt || b.arrivedAt).length;
  const arrived = brands.filter((b) => b.arrivedAt).length;
  const step: ProjectStep = deliveredAt
    ? "delivered"
    : total && arrived === total
      ? "arrived"
      : total && ordered === total
        ? "ordered"
        : ordered > 0
          ? "partial"
          : "todo";
  return { total, ordered, arrived, step };
}

export const PROJECT_STEP_LABEL: Record<ProjectStep, string> = {
  todo: "À commander",
  partial: "Commande en cours",
  ordered: "Commandé chez les marques",
  arrived: "Arrivé chez Mikado Deco",
  delivered: "Livré",
};

export const BRAND_STEP_LABEL: Record<BrandStep, string> = {
  todo: "À commander",
  ordered: "Commandé",
  arrived: "Arrivé",
};
