import { shopifyTimeout, type Admin } from "./shopify-api.server";
import type { PurchaseOrder } from "../domain/supplier-orders";

// Commandes fournisseurs (Cyril, 13/12/2026) : lecture des bons de commande
// Shopify et de leurs transferts. Rien n'est écrit dans Shopify.
//
// Shopify n'ouvre la lecture des bons qu'à partir de la version 2026-10 de
// l'API Admin, avec les droits read_inventory_purchase_orders et
// read_inventory_transfers (changelog Shopify du 17/09/2026), plus
// read_inventory_shipments pour les envois (quantités reçues, arrivée annoncée). Le reste de
// l'outil reste en 2026-07.

export const PURCHASE_API_VERSION = "2026-10";

/** Dix bons par page (coût de la requête), au plus dix pages : les 100 plus récents. */
const PAGE = 10;
const PAGES = 10;

const purchaseOrdersQuery = `query SupplierOrders($before: String) { inventoryPurchaseOrders(last: ${PAGE}, before: $before) { nodes { id name status dateCreated orderedAt archivedAt origin { supplierName } lineItems(first: 50) { nodes { title variantTitle totalQuantity inventoryItem { sku } } } transfers(first: 3) { nodes { id name status totalQuantity shipments(first: 5) { nodes { status totalAcceptedQuantity totalReceivedQuantity dateReceived tracking { arrivesAt } } } } } } pageInfo { hasPreviousPage startCursor } } }`;
export const supplierOrdersOperations = { purchaseOrdersQuery };

type RawOrder = {
  id: string;
  name: string;
  status: string;
  dateCreated: string;
  orderedAt: string | null;
  archivedAt: string | null;
  origin: { supplierName: string | null } | null;
  lineItems: {
    nodes: {
      title: string | null;
      variantTitle: string | null;
      totalQuantity: number;
      inventoryItem: { sku: string | null } | null;
    }[];
  };
  transfers: {
    nodes: {
      id: string;
      name: string;
      status: string;
      totalQuantity: number;
      shipments: {
        nodes: {
          status: string;
          totalAcceptedQuantity: number;
          totalReceivedQuantity: number;
          dateReceived: string | null;
          tracking: { arrivesAt: string | null } | null;
        }[];
      };
    }[];
  };
};

type Page = {
  inventoryPurchaseOrders: {
    nodes: RawOrder[];
    pageInfo: { hasPreviousPage: boolean; startCursor: string | null };
  };
};

export function toPurchaseOrder(o: RawOrder): PurchaseOrder {
  return {
    id: o.id,
    name: o.name,
    status: o.status,
    dateCreated: o.dateCreated,
    orderedAt: o.orderedAt ?? null,
    archivedAt: o.archivedAt,
    supplier: o.origin?.supplierName ?? "",
    lines: o.lineItems.nodes.map((l) => ({
      title: l.title ?? "",
      variantTitle: l.variantTitle,
      sku: l.inventoryItem?.sku ?? null,
      qty: l.totalQuantity,
    })),
    transfers: o.transfers.nodes.map((t) => ({
      id: t.id,
      name: t.name,
      status: t.status,
      totalQuantity: t.totalQuantity,
      shipments: t.shipments.nodes.map((s) => ({
        status: s.status,
        totalAcceptedQuantity: s.totalAcceptedQuantity,
        totalReceivedQuantity: s.totalReceivedQuantity,
        arrivesAt: s.tracking?.arrivesAt ?? null,
        dateReceived: s.dateReceived ?? null,
      })),
    })),
  };
}

/**
 * - ok : bons lus ;
 * - access : l'app n'a pas encore les droits de lecture (à accepter dans Shopify) ;
 * - error : Shopify indisponible, la page s'affiche sans le bloc.
 */
export type SupplierOrdersResult =
  | { state: "ok"; orders: PurchaseOrder[]; truncated: boolean }
  | { state: "access" }
  | { state: "error" };

class AccessDenied extends Error {}

async function page(
  admin: Admin,
  variables: Record<string, unknown>,
): Promise<Page> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const res = await Promise.race([
    admin.graphql(purchaseOrdersQuery, { variables }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error("délai")), shopifyTimeout(false));
    }),
  ]).finally(() => clearTimeout(timer));
  if (res.status === 401 || res.status === 403) throw new AccessDenied();
  if (!res.ok) throw Error(`Shopify ${res.status}`);
  const body = (await res.json()) as {
    data?: Page | null;
    errors?: { message?: string; extensions?: { code?: string } }[];
  };
  if (body.errors?.length) {
    if (
      body.errors.some(
        (e) =>
          e.extensions?.code === "ACCESS_DENIED" ||
          /access denied/i.test(e.message || ""),
      )
    )
      throw new AccessDenied();
    throw Error("Réponse Shopify incomplète");
  }
  if (!body.data) throw Error("Réponse Shopify incomplète");
  return body.data;
}

/** Bons (brouillons et commandés ; les archivés sont écartés ensuite), les plus récents d'abord. */
export async function readPurchaseOrders(
  admin: Admin,
): Promise<SupplierOrdersResult> {
  const orders: PurchaseOrder[] = [];
  let before: string | null = null,
    truncated = false;
  try {
    for (let i = 0; i < PAGES; i++) {
      const data: Page = await page(admin, { before });
      const conn = data.inventoryPurchaseOrders;
      orders.push(...[...conn.nodes].reverse().map(toPurchaseOrder));
      if (!conn.pageInfo.hasPreviousPage || !conn.pageInfo.startCursor) {
        before = null;
        break;
      }
      before = conn.pageInfo.startCursor;
    }
    truncated = before !== null;
  } catch (e) {
    return e instanceof AccessDenied ? { state: "access" } : { state: "error" };
  }
  return { state: "ok", orders, truncated };
}

let recent: { at: number; orders: PurchaseOrder[] } | null = null;

/**
 * Bons pour la page « Commandes » et le suivi d'un devis (constat 16) : null
 * en démonstration, sans accès Shopify ou si Shopify ne répond pas ; la
 * saisie à la main reste alors la seule voie. Gardés une minute.
 */
export async function loadPurchases(demo: boolean): Promise<PurchaseOrder[] | null> {
  if (demo) return null;
  if (recent && Date.now() - recent.at < 60_000) return recent.orders;
  try {
    const { standaloneAdmin } = await import("./admin-client.server");
    const r = await readPurchaseOrders(standaloneAdmin(PURCHASE_API_VERSION));
    if (r.state !== "ok") return null;
    recent = { at: Date.now(), orders: r.orders };
    return r.orders;
  } catch {
    return null;
  }
}

/** Démonstration : trois marques, un bon par étape. */
export function demoPurchaseOrders(now = new Date()): PurchaseOrder[] {
  const ago = (d: number) =>
    new Date(now.getTime() - d * 86_400_000).toISOString();
  const ahead = (d: number) =>
    new Date(now.getTime() + d * 86_400_000).toISOString().slice(0, 10);
  const shipment = (
    accepted: number,
    received: number,
    status: string,
    arrivesAt: string | null = null,
  ) => ({
    status,
    totalAcceptedQuantity: accepted,
    totalReceivedQuantity: received,
    arrivesAt,
  });
  const transfer = (
    status: string,
    total: number,
    shipments: PurchaseOrder["transfers"][0]["shipments"],
  ) => ({
    id: `gid://shopify/InventoryTransfer/${total}${status.length}`,
    name: `#T${total}`,
    status,
    totalQuantity: total,
    shipments,
  });
  return [
    {
      id: "gid://shopify/InventoryPurchaseOrder/1",
      name: "#PO1",
      status: "ORDERED",
      dateCreated: ago(30),
      archivedAt: null,
      supplier: "HAY",
      lines: [
        {
          title: "About A Chair AAC 22",
          variantTitle: "Chêne",
          sku: "DEMO-102-1",
          qty: 4,
        },
      ],
      transfers: [transfer("TRANSFERRED", 4, [shipment(4, 4, "RECEIVED")])],
    },
    {
      id: "gid://shopify/InventoryPurchaseOrder/2",
      name: "#PO2",
      status: "ORDERED",
      dateCreated: ago(12),
      archivedAt: null,
      supplier: "Muuto",
      lines: [
        {
          title: "Outline Sofa",
          variantTitle: "3 places",
          sku: "DEMO-201-1",
          qty: 1,
        },
        { title: "Fiber Chair", variantTitle: null, sku: "DEMO-202-1", qty: 6 },
      ],
      transfers: [
        transfer("IN_PROGRESS", 7, [
          shipment(4, 4, "PARTIALLY_RECEIVED", ahead(5)),
        ]),
      ],
    },
    {
      id: "gid://shopify/InventoryPurchaseOrder/3",
      name: "#PO3",
      status: "ORDERED",
      dateCreated: ago(4),
      archivedAt: null,
      supplier: "Vitra",
      lines: [
        {
          title: "Eames Plastic Chair",
          variantTitle: "Blanc",
          sku: "DEMO-301-1",
          qty: 2,
        },
      ],
      transfers: [
        transfer("READY_TO_SHIP", 2, [shipment(0, 0, "IN_TRANSIT", ahead(14))]),
      ],
    },
    {
      id: "gid://shopify/InventoryPurchaseOrder/4",
      name: "#PO4",
      status: "ORDERED",
      dateCreated: ago(2),
      archivedAt: null,
      supplier: "Vitra",
      lines: [
        { title: "Tip Ton", variantTitle: "Noir", sku: "DEMO-302-1", qty: 3 },
      ],
      transfers: [],
    },
    {
      id: "gid://shopify/InventoryPurchaseOrder/5",
      name: "#PO5",
      status: "DRAFT",
      dateCreated: ago(1),
      archivedAt: null,
      supplier: "Ferm Living",
      lines: [
        {
          title: "Pond Mirror",
          variantTitle: "Small",
          sku: "DEMO-401-1",
          qty: 2,
        },
      ],
      transfers: [],
    },
  ];
}
