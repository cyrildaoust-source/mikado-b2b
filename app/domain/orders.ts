import { decodeJson, objectOf } from "./json-tree";
import { services, selectedLines, type Line, type QuoteState } from "./quote";

export const NO_BRAND = "Sans marque";

export * from "./order-status";

export type OrderLine = { key: string; name: string; sku: string; qty: number; received: number };

export type BrandOrderView = {
  vendor: string;
  lines: OrderLine[];
  orderedAt: string | null;
  reference: string;
  arrivedAt: string | null;
  expectedAt: string | null;
  revisedAt: string | null;
  delayCause: string;
};

export function withReceived(lines: Omit<OrderLine, "received">[], raw: string): OrderLine[] {
  const saved = objectOf(decodeJson(raw || "{}")) ?? {};
  return lines.map((l) => {
    const n = Number(saved[l.key]);
    return { ...l, received: Number.isFinite(n) ? Math.max(0, Math.min(l.qty, Math.floor(n))) : 0 };
  });
}

export function receivedOf(b: { lines: OrderLine[] }) {
  const total = b.lines.reduce((s, l) => s + l.qty, 0);
  const received = b.lines.reduce((s, l) => s + l.received, 0);
  return { received, total, partial: received > 0 && received < total };
}

export function goods(s: QuoteState): Line[] {
  const service = new Set(services(s).map((e) => e.id));
  return selectedLines(s).filter((l) => !l.deliveryFee && !service.has(l.id));
}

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
    list.push({ key: `${base}#${twins}`, name: l.name, sku: l.sku, qty: l.qty });
    out.set(v, list);
  }
  return out;
}
