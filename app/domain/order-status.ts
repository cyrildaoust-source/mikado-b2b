export type BrandStep = "todo" | "ordered" | "arrived";
export type ProjectStep = "todo" | "partial" | "ordered" | "arrived" | "delivered";

export function brandStep(b: { orderedAt: unknown; arrivedAt: unknown }): BrandStep {
  if (b.arrivedAt) return "arrived";
  if (b.orderedAt) return "ordered";
  return "todo";
}

/** Date posée (objet Date côté serveur, texte une fois sérialisée), ou rien. */
type Moment = Date | string | null | undefined;

/** Où en est le projet, pour l'architecte et le client. */
export function projectProgress(
  brands: { orderedAt: Moment; arrivedAt: Moment }[],
  deliveredAt: Moment,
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

export const ORDER_VIEWS = [
  { key: "a-commander", label: "À commander" },
  { key: "en-route", label: "En route" },
  { key: "a-livrer", label: "À livrer" },
  { key: "livres", label: "Livrés" },
] as const;
export type OrderView = (typeof ORDER_VIEWS)[number]["key"];

/** Un raccourci vers un projet ouvre l’étape à traiter. Un onglet choisi reste prioritaire. */
export function orderView(requested: string | null, step?: ProjectStep): OrderView {
  const view = ORDER_VIEWS.find((v) => v.key === requested);
  if (view) return view.key;
  if (step === "delivered") return "livres";
  if (step === "arrived") return "a-livrer";
  if (step === "ordered") return "en-route";
  return "a-commander";
}

/** Les deux premières files comptent des commandes par marque, les deux autres des projets. */
export function orderCounts(
  projects: { deliveredAt: string | null; progress: ReturnType<typeof projectProgress> }[],
  deliveredTotal: number,
): Record<OrderView, number> {
  const counts = { "a-commander": 0, "en-route": 0, "a-livrer": 0, livres: deliveredTotal };
  for (const { deliveredAt, progress } of projects) {
    if (deliveredAt) continue;
    counts["a-commander"] += progress.total - progress.ordered;
    counts["en-route"] += progress.ordered - progress.arrived;
    if (progress.step === "arrived") counts["a-livrer"]++;
  }
  return counts;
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

export function receivedOf(b: { lines: { qty: number; received: number }[] }) {
  const total = b.lines.reduce((s, l) => s + l.qty, 0);
  const received = b.lines.reduce((s, l) => s + l.received, 0);
  return { received, total, partial: received > 0 && received < total };
}
