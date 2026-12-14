type Lotish = { qty: number; discount?: number; parts?: Part[] };
type Part = { qty: number; discount?: number };

export function expandLine<L extends Lotish>(l: L): Omit<L, "parts">[] {
  if (!l.parts?.length) return [l];
  return (l.parts as unknown as Omit<L, "parts">[]).map((p) => ({
    ...p,
    qty: p.qty * l.qty,
    discount: l.discount,
  }));
}

export const isLot = (l: { parts?: unknown[] }) => Boolean(l.parts?.length);
