/**
 * Commandes fournisseurs (Cyril, 13/12/2026) : les bons de commande Shopify
 * et leurs transferts, lus pour dire par marque ce qui est commandé, ce qui
 * est en route et ce qui est reçu. Lecture seule : Cyril crée les bons et
 * reçoit la marchandise dans Shopify, l'outil ne fait que regarder.
 *
 * Dans Shopify, on reçoit sur le transfert lié au bon, pas sur le bon : un bon
 * commandé sans transfert ne peut pas être reçu, l'outil le signale.
 */

export type PurchaseShipment = {
  status: string;
  totalAcceptedQuantity: number;
  totalReceivedQuantity: number;
  arrivesAt: string | null;
  /** Réception terminée de l'envoi (API 2026-10), absente en démonstration. */
  dateReceived?: string | null;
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

/** Bon de commande Shopify, tel que lu par l'API (version 2026-10). */
export type PurchaseOrder = {
  id: string;
  name: string;
  status: string;
  dateCreated: string;
  /** Passage du bon à « Commandé », absent en démonstration. */
  orderedAt?: string | null;
  archivedAt: string | null;
  supplier: string;
  lines: PurchaseLine[];
  transfers: PurchaseTransfer[];
};

/**
 * Où en est un bon :
 * - draft : brouillon, pas encore marqué « Commandé » ;
 * - no-transfer : commandé, mais sans transfert, donc impossible à recevoir ;
 * - waiting : commandé, rien de reçu ;
 * - partial : une partie reçue ;
 * - received : tout est reçu (transfert « Transféré »).
 */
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
  /** Pièces commandées sur le bon. */
  ordered: number;
  /** Pièces acceptées en stock à la réception. */
  accepted: number;
  /** Arrivée annoncée sur l'envoi, si elle a été saisie. */
  arrivesAt: string | null;
};

export type SupplierRow = {
  supplier: string;
  orders: PurchaseView[];
  /** Pièces commandées et pas encore reçues, tous bons ouverts confondus. */
  pending: number;
};

export type SupplierOrders = {
  /** Marques avec au moins un bon ouvert (brouillon, en route, partiel, sans transfert). */
  open: SupplierRow[];
  /** Bons entièrement reçus, les plus récents d'abord. */
  received: PurchaseView[];
  /** Bons commandés sans transfert : à créer dans Shopify avant la réception. */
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
    .map((s) => s.arrivesAt as string)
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

/** Marque d'un bon : le fournisseur choisi dans Shopify. */
export function supplierOf(po: Pick<PurchaseOrder, "supplier">) {
  return po.supplier.trim() || "Fournisseur sans nom";
}

/** Bons reçus montrés sur l'accueil. */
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

/**
 * Références d'un projet trouvées sur un bon commandé (repère pour cocher la
 * page « Commandes ») : le bon peut aussi servir au stock du magasin, l'outil
 * ne coche donc rien lui-même.
 */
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
  const wanted = [...new Set(skus.map((s) => s.trim()).filter(Boolean))];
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

/**
 * Constat 16 (Cyril, 14/12/2026) : « Commandé » et « Arrivé » d'une marque
 * viennent des bons Shopify. Un bon commandé porte la marque s'il contient un
 * SKU de ses lignes et date d'après le début du projet (un bon plus ancien
 * servait le stock), ou si son nom est la référence notée chez la marque.
 * Arrivé : tous les bons liés sont reçus et couvrent tous les SKU (ou le bon
 * vient de la référence). Faute de date de réception, la date du bon.
 */
export type BrandPurchase = {
  orders: { name: string; step: PurchaseStep; arrivesAt: string | null }[];
  /** SKU de la marque trouvés sur un bon, sur le total des SKU. */
  found: number;
  of: number;
  orderedAt: string;
  arrived: boolean;
  arrivedAt: string | null;
  arrivesAt: string | null;
};

const poKey = (s: string) => s.trim().replace(/^#/, "").toLowerCase();

export function brandPurchase(
  skus: string[],
  reference: string,
  pos: PurchaseOrder[],
  since: string | null = null,
): BrandPurchase | null {
  const wanted = new Set(skus.map((s) => s.trim()).filter(Boolean));
  const ref = poKey(reference);
  // Un jour de marge : bon préparé la veille de la contresignature.
  const from = since ? new Date(since).getTime() - 86_400_000 : -Infinity;
  const found = new Set<string>();
  let byRef = false;
  const linked = pos.filter((po) => {
    if (po.archivedAt || po.status !== "ORDERED") return false;
    if (ref && poKey(po.name) === ref) {
      byRef = true;
      for (const l of po.lines) if (l.sku && wanted.has(l.sku.trim())) found.add(l.sku.trim());
      return true;
    }
    if (new Date(po.orderedAt ?? po.dateCreated).getTime() < from) return false;
    const hits = po.lines.flatMap((l) => {
      const sku = l.sku?.trim();
      return sku && wanted.has(sku) ? [sku] : [];
    });
    hits.forEach((h) => found.add(h));
    return hits.length > 0;
  });
  if (!linked.length) return null;
  const views = linked.map(purchaseView);
  const dates = (xs: (string | null | undefined)[]) =>
    xs.filter((x): x is string => !!x).sort();
  const arrived =
    views.every((v) => v.step === "received") &&
    (byRef || found.size === wanted.size);
  const ordered = dates(linked.map((po) => po.orderedAt ?? po.dateCreated));
  const received = dates(
    linked.flatMap((po) =>
      po.transfers.flatMap((t) => t.shipments.map((s) => s.dateReceived)),
    ),
  );
  return {
    orders: views.map((v) => ({ name: v.name, step: v.step, arrivesAt: v.arrivesAt })),
    found: found.size,
    of: wanted.size,
    orderedAt: ordered[0],
    arrived,
    arrivedAt: arrived ? (received.at(-1) ?? ordered.at(-1)!) : null,
    arrivesAt: dates(views.map((v) => v.arrivesAt))[0] ?? null,
  };
}

/** Bloc de l'accueil : bons lus, droits pas encore acceptés, ou Shopify indisponible. */
export type SupplierBlock =
  | {
      state: "ok";
      summary: SupplierOrders;
      truncated: boolean;
      /** Devis de l'accueil → ses références trouvées sur un bon commandé. */
      projects: Record<number, ProjectPurchase>;
    }
  | { state: "access" }
  | { state: "error" };
