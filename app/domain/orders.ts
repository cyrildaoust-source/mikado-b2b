import { lineTotal, services, selectedLines, type Line, type QuoteState } from "./quote";
import type { BrandPurchase } from "./supplier-orders";

/**
 * Commandes d'un projet par marque (Cyril, 02/12/2026). Shopify confirme la
 * commande du client et tient le stock ; Mikado Deco coche ici ce qu'il a
 * commandé chez chaque marque et ce qui est arrivé au magasin.
 */

/** Marque d'une ligne saisie à la main, sans fiche du catalogue. */
export const NO_BRAND = "Sans marque";

export type BrandStep = "todo" | "ordered" | "arrived";
export type ProjectStep = "todo" | "partial" | "ordered" | "arrived" | "delivered";

/** Ligne commandée ; `key` la retrouve d'un chargement à l'autre, `received` compte l'arrivé (constat 36). */
/** `net` : total HTVA de la ligne au prix du devis (centimes), jamais un prix d'achat. */
export type OrderLine = { key: string; name: string; sku: string; qty: number; net: number; received: number };

export type BrandOrderView = {
  vendor: string;
  lines: OrderLine[];
  orderedAt: string | null;
  reference: string;
  arrivedAt: string | null;
  /** Arrivée annoncée par la marque, date révisée et cause du retard (constat 36). */
  expectedAt: string | null;
  revisedAt: string | null;
  delayCause: string;
  /**
   * Constat 16 : d'où viennent « Commandé » et « Arrivé ». shopify : d'un bon
   * Shopify lié ; none : Shopify lu, aucun bon lié ; offline : Shopify non
   * lu (démonstration, accès, panne), saisie à la main seule.
   */
  link: BrandLink;
  purchase: BrandPurchase | null;
};

export type BrandLink = "shopify" | "none" | "offline";

/**
 * Le bon Shopify l'emporte sur la saisie pour « Commandé » ; « Arrivé » saisi
 * à la main reste tant que Shopify ne dit pas reçu (marchandise reçue hors bon).
 */
export function withPurchase(
  b: Omit<BrandOrderView, "link" | "purchase">,
  purchase: BrandPurchase | null,
  read: boolean,
): BrandOrderView {
  if (!read) return { ...b, link: "offline", purchase: null };
  if (!purchase) return { ...b, link: "none", purchase: null };
  return {
    ...b,
    link: "shopify",
    purchase,
    orderedAt: purchase.orderedAt,
    arrivedAt: purchase.arrived ? purchase.arrivedAt : b.arrivedAt,
    reference: b.reference || purchase.orders.map((o) => o.name).join(", "),
    expectedAt: b.expectedAt ?? purchase.arrivesAt,
  };
}

/**
 * Un seul état par marque (relecture du 15/12/2026, défaut 3) : une marque
 * arrivée chez Mikado Deco a toutes ses pièces reçues, et ses dates annoncée
 * et révisée ne disent plus rien. Sans cette règle, la fiche affichait en même
 * temps « Arrivé le 15 déc. », « Reçu 0 / 1 » et « Arrivée annoncée le 24 déc. »,
 * ou une marque arrivée jamais commandée.
 * Les quantités enregistrées restent en base : annuler l'arrivée les retrouve.
 */
export function settled<T extends Omit<BrandOrderView, "link" | "purchase">>(b: T): T {
  if (!b.arrivedAt) return b;
  return {
    ...b,
    // Arrivé sans date de commande (saisie ancienne) : commandé au plus tard ce jour-là.
    orderedAt: b.orderedAt ?? b.arrivedAt,
    lines: b.lines.map((l) => ({ ...l, received: l.qty })),
    expectedAt: null,
    revisedAt: null,
    delayCause: "",
  };
}

/** Quantités reçues lues dans le JSON enregistré, bornées à la quantité commandée. */
export function withReceived(lines: Omit<OrderLine, "received">[], raw: string): OrderLine[] {
  let saved: Record<string, unknown> = {};
  try {
    saved = JSON.parse(raw || "{}") ?? {};
  } catch {
    saved = {};
  }
  return lines.map((l) => {
    const n = Number(saved[l.key]);
    return { ...l, received: Number.isFinite(n) ? Math.max(0, Math.min(l.qty, Math.floor(n))) : 0 };
  });
}

/** Montant HTVA de la commande à une marque, au prix du devis (relecture, défaut 15). */
export const brandNet = (b: { lines: { net: number }[] }) => b.lines.reduce((n, l) => n + l.net, 0);
/** Nombre d'articles commandés à une marque. */
export const brandItems = (b: { lines: { qty: number }[] }) => b.lines.reduce((n, l) => n + l.qty, 0);

/**
 * « 1 produit · 2 pièces » (relecture 5, défaut 25) : le nombre de lignes,
 * puis la quantité quand elle diffère ; « 3 produits » sinon.
 */
export function brandItemsLabel(b: { lines: { qty: number }[] }) {
  const n = b.lines.length;
  const q = brandItems(b);
  const products = `${n} produit${n > 1 ? "s" : ""}`;
  return q === n ? products : `${products} · ${q} pièce${q > 1 ? "s" : ""}`;
}

/** Reçu et attendu pour une marque : « 4 sur 6 ». */
export function receivedOf(b: { lines: OrderLine[] }) {
  const total = b.lines.reduce((s, l) => s + l.qty, 0);
  const received = b.lines.reduce((s, l) => s + l.received, 0);
  return { received, total, partial: received > 0 && received < total };
}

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
  const out = new Map<string, Omit<OrderLine, "received">[]>();
  for (const l of lines) {
    const v = (vendorOf(l) || "").trim() || NO_BRAND;
    const list = out.get(v) ?? [];
    const base = l.sku || l.name;
    const twins = list.filter((x) => x.key.split("#")[0] === base).length;
    list.push({ key: `${base}#${twins}`, name: l.name, sku: l.sku, qty: l.qty, net: lineTotal(l) });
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
