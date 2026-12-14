export const SAMPLE_STATUSES = ["requested", "ready", "sent", "returned", "cancelled"] as const;
export type SampleStatus = (typeof SAMPLE_STATUSES)[number];

export const SAMPLE_DELIVERIES = ["magasin", "envoi"] as const;
export type SampleDelivery = (typeof SAMPLE_DELIVERIES)[number];

export const STATUS_LABELS: Record<SampleStatus, string> = {
  requested: "Demandée",
  ready: "Prête au magasin",
  sent: "Envoyée",
  returned: "Rendue",
  cancelled: "Annulée",
};

export const DELIVERY_LABELS: Record<SampleDelivery, string> = {
  magasin: "Je passe au magasin d'Uccle",
  envoi: "À m'envoyer",
};

export const SAMPLE_ITEMS_MAX = 30;
export const SAMPLE_REQUESTS_PER_DAY = 10;
export const SAMPLE_RETURN_DAYS = 30;

const NEXT: Record<SampleStatus, SampleStatus[]> = {
  requested: ["ready", "sent", "cancelled"],
  ready: ["returned", "sent", "cancelled"],
  sent: ["returned"],
  returned: [],
  cancelled: [],
};

export function nextStatuses(status: string): SampleStatus[] {
  return isStatus(status) ? NEXT[status] : [];
}

export function canMove(from: string, to: string) {
  return nextStatuses(from).includes(to as SampleStatus);
}

export function isStatus(s: unknown): s is SampleStatus {
  return typeof s === "string" && (SAMPLE_STATUSES as readonly string[]).includes(s);
}

export const canCancelOwn = (status: string) => status === "requested";

export const ACTION_LABELS: Record<SampleStatus, string> = {
  requested: "",
  ready: "Prête au magasin",
  sent: "Envoyée",
  returned: "Rendue",
  cancelled: "Annuler la demande",
};

export type SampleItemInput = {
  variantId: string;
  productId: string;
  vendor: string;
  title: string;
  finish: string;
  sku: string;
  image: string;
};

const text = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

const safeImage = (v: unknown) => {
  const s = text(v, 600);
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.hostname === "cdn.shopify.com" ? s : "";
  } catch {
    return "";
  }
};

export function parseSampleItems(raw: unknown): SampleItemInput[] {
  let list: unknown;
  try {
    list = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: SampleItemInput[] = [];
  for (const x of list) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const variantId = text(o.variantId, 120);
    const title = text(o.title, 300);
    if (!/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(variantId) || !title) continue;
    if (seen.has(variantId)) continue;
    seen.add(variantId);
    out.push({
      variantId,
      productId: text(o.productId, 120),
      vendor: text(o.vendor, 150),
      title,
      finish: text(o.finish, 200),
      sku: text(o.sku, 80),
      image: safeImage(o.image),
    });
    if (out.length >= SAMPLE_ITEMS_MAX) break;
  }
  return out;
}

export function parseNeededBy(raw: unknown, now = new Date()): Date | null {
  const s = text(raw, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  return d < today ? null : d;
}

export function parseDelivery(raw: unknown): SampleDelivery {
  return raw === "envoi" ? "envoi" : "magasin";
}

export function isOverdue(
  r: { status: string; readyAt: Date | string | null; sentAt: Date | string | null },
  now = new Date(),
) {
  if (r.status !== "ready" && r.status !== "sent") return false;
  const from = r.status === "sent" ? r.sentAt : r.readyAt;
  if (!from) return false;
  const days = (now.getTime() - new Date(from).getTime()) / 86400000;
  return days > SAMPLE_RETURN_DAYS;
}

export const sampleNumber = (id: number) => `ECH-${String(id).padStart(4, "0")}`;
