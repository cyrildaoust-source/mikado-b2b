/**
 * Dans Shopify, on reçoit sur le transfert lié au bon, pas sur le bon : un bon
 * commandé sans transfert ne peut pas être reçu, l'outil le signale.
 */

export const PURCHASE_PAGE_SIZE = 10;
export const PURCHASE_PAGE_COUNT = 10;

export type PurchaseShipment = {
  status: string;
  totalAcceptedQuantity: number;
  totalReceivedQuantity: number;
  arrivesAt: string | null;
};

export type PurchaseTransfer = {
  id: string;
  name: string;
  status: string;
  totalQuantity: number;
  shipments: PurchaseShipment[];
};

export type PurchaseLine = {
  title: string;
  variantTitle: string | null;
  sku: string | null;
  qty: number;
};

export type PurchaseOrder = {
  id: string;
  name: string;
  status: string;
  dateCreated: string;
  archivedAt: string | null;
  supplier: string;
  lines: PurchaseLine[];
  transfers: PurchaseTransfer[];
};

export type PurchaseStep =
  "draft" | "no-transfer" | "waiting" | "partial" | "received";

export const PURCHASE_STEP_LABEL: Record<PurchaseStep, string> = {
  draft: "Brouillon",
  "no-transfer": "Transfert à créer",
  waiting: "En route",
  partial: "Reçu en partie",
  received: "Reçu",
};

export type PurchaseView = {
  id: string;
  name: string;
  step: PurchaseStep;
  orderedAt: string;
  ordered: number;
  accepted: number;
  arrivesAt: string | null;
};

export type SupplierRow = {
  supplier: string;
  orders: PurchaseView[];
  pending: number;
};

export type SupplierOrders = {
  open: SupplierRow[];
  received: PurchaseView[];
  missingTransfer: number;
  drafts: number;
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function purchaseStep(po: PurchaseOrder): PurchaseStep {
  if (po.status === "DRAFT") return "draft";
  const live = po.transfers.filter((t) => t.status !== "CANCELED");
  if (!live.length) return "no-transfer";
  if (live.every((t) => t.status === "TRANSFERRED")) return "received";
  const handled = sum(
    live.flatMap((t) => t.shipments.map((s) => s.totalReceivedQuantity)),
  );
  return handled > 0 ? "partial" : "waiting";
}

export function purchaseView(po: PurchaseOrder): PurchaseView {
  const live = po.transfers.filter((t) => t.status !== "CANCELED");
  const shipments = live.flatMap((t) => t.shipments);
  const arrivals = shipments
    .filter((s) => s.status !== "RECEIVED" && s.arrivesAt)
    .map((s) => /* SAFETY: le filtre précédent ne garde que les envois avec une date. */ s.arrivesAt as string)
    .sort();
  return {
    id: po.id,
    name: po.name,
    step: purchaseStep(po),
    orderedAt: po.dateCreated,
    ordered: sum(po.lines.map((l) => l.qty)),
    accepted: sum(shipments.map((s) => s.totalAcceptedQuantity)),
    arrivesAt: arrivals[0] ?? null,
  };
}

export function supplierOf(po: Pick<PurchaseOrder, "supplier">) {
  return po.supplier.trim() || "Fournisseur sans nom";
}

export const RECEIVED_SHOWN = 10;

export function supplierOrders(pos: PurchaseOrder[]): SupplierOrders {
  const live = pos.filter((p) => !p.archivedAt);
  const bySupplier = new Map<string, PurchaseView[]>();
  const received: PurchaseView[] = [];
  let missingTransfer = 0,
    drafts = 0;
  for (const po of live) {
    const v = purchaseView(po);
    if (v.step === "received") {
      received.push(v);
      continue;
    }
    if (v.step === "no-transfer") missingTransfer++;
    if (v.step === "draft") drafts++;
    const key = supplierOf(po);
    bySupplier.set(key, [...(bySupplier.get(key) ?? []), v]);
  }
  const newest = (a: PurchaseView, b: PurchaseView) =>
    b.orderedAt.localeCompare(a.orderedAt);
  const open = [...bySupplier.entries()]
    .map(([supplier, orders]) => ({
      supplier,
      orders: orders.sort(newest),
      pending: sum(
        orders
          .filter((o) => o.step !== "draft")
          .map((o) => Math.max(0, o.ordered - o.accepted)),
      ),
    }))
    .sort((a, b) => a.supplier.localeCompare(b.supplier, "fr"));
  return {
    open,
    received: received.sort(newest).slice(0, RECEIVED_SHOWN),
    missingTransfer,
    drafts,
  };
}

export type ProjectPurchase = {
  found: number;
  of: number;
  received: number;
  orders: string[];
};

export function projectPurchase(
  skus: string[],
  pos: PurchaseOrder[],
): ProjectPurchase | null {
  const wanted = [...new Set(skus.flatMap((s) => s.trim() || []))];
  if (!wanted.length) return null;
  const found = new Set<string>(),
    received = new Set<string>(),
    orders = new Set<string>();
  for (const po of pos) {
    if (po.archivedAt || po.status !== "ORDERED") continue;
    const step = purchaseStep(po);
    for (const l of po.lines) {
      const sku = l.sku?.trim();
      if (!sku || !wanted.includes(sku)) continue;
      found.add(sku);
      orders.add(po.name);
      if (step === "received") received.add(sku);
    }
  }
  if (!found.size) return null;
  return {
    found: found.size,
    of: wanted.length,
    received: received.size,
    orders: [...orders],
  };
}

export type SupplierBlock =
  | {
      state: "ok";
      summary: SupplierOrders;
      truncated: boolean;
      projects: (ProjectPurchase & { id: number; title: string })[];
    }
  | { state: "access" }
  | { state: "error" };
