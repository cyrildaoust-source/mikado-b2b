import { publicUnitPrice } from "./pro";
import {
  lineTotal,
  quoteSections,
  removeLine,
  repriceExtras,
  syncLot,
  totals,
  type Line,
  type QuoteState,
} from "./quote";

export type Fresh = {
  sourcePrice: number;
  sourceIncludesTax: boolean;
  sourceVatRate: number | null;
};
export type Snapshot = Record<string, Fresh | null>;

export type CheckRole = "retenu" | "alternative" | "option" | "option-non-cochee";
export type CheckItem = {
  id: string;
  groupId: string | null;
  name: string;
  image: string;
  sku: string;
  room: string;
  role: CheckRole;
  lot: string | null;
  counted: boolean;
  qty: number;
  status: "ok" | "price" | "gone";
  before: number;
  after: number | null;
  manual: boolean;
  delta: number;
  canAbsorb: boolean;
  absorbDiscount: number | null;
};
export type QuoteCheck = {
  items: CheckItem[];
  counts: { ok: number; price: number; gone: number };
  totalBefore: number;
  totalAfter: number;
  impact: number;
};

export function catalogueKey(
  l: Pick<Line, "variantId" | "sku">,
  demoSkus?: Set<string>,
): string | null {
  if (l.variantId) return l.variantId;
  if (demoSkus && l.sku && demoSkus.has(l.sku)) return `sku:${l.sku}`;
  return null;
}

export function catalogueKeys(s: QuoteState, demoSkus?: Set<string>): string[] {
  const keys = new Set<string>();
  for (const l of allLines(s)) {
    const k = catalogueKey(l, demoSkus);
    if (k) keys.add(k);
  }
  return [...keys];
}

function allLines(s: QuoteState): Line[] {
  // SAFETY: un produit de lot a les champs d'une ligne.
  const flat = (l: Line): Line[] => [l, ...((l.parts ?? []) as Line[])];
  return [...s.groups.flatMap((g) => g.items.flatMap(flat)), ...s.extras.flatMap(flat)];
}

const sameSource = (l: Line, f: Fresh) =>
  l.sourcePrice === f.sourcePrice &&
  l.sourceIncludesTax === f.sourceIncludesTax &&
  (l.sourceVatRate ?? null) === (f.sourceVatRate ?? null);

const followsCatalogue = (l: Line) =>
  l.sourcePrice === null || l.price === publicUnitPrice(l);

export function reprice<L extends Line>(l: L, f: Fresh): L {
  const next = { ...l, ...f };
  return followsCatalogue(l)
    ? { ...next, price: publicUnitPrice(next), priceConfirmed: true }
    : next;
}

function absorbing(before: Line, after: Line): number | null {
  const was = lineTotal(before);
  const full = lineTotal({ ...after, discount: 0 });
  if (full <= was || full <= 0) return null;
  const d = Math.ceil((1 - was / full) * 10000) / 100;
  return d > 0 && d < 100 ? d : null;
}

export function checkQuote(
  s: QuoteState,
  snapshot: Snapshot,
  demoSkus?: Set<string>,
): QuoteCheck {
  const rooms = new Map<string, string>();
  for (const section of quoteSections(s))
    for (const g of section.groups) rooms.set(g.id, section.title);
  const items: CheckItem[] = [];
  const visit = (
    l: Line,
    ctx: {
      groupId: string | null;
      room: string;
      role: CheckRole;
      counted: boolean;
      lot: string | null;
      simple: boolean;
    },
  ) => {
    const key = catalogueKey(l, demoSkus);
    if (!key || !(key in snapshot)) return;
    const f = snapshot[key];
    const before = publicUnitPrice(l);
    if (f === null) {
      items.push({
        ...base(l, ctx),
        status: "gone",
        before,
        after: null,
        manual: !followsCatalogue(l),
        delta: 0,
        canAbsorb: false,
        absorbDiscount: null,
      });
      return;
    }
    const next = reprice(l, f);
    const after = publicUnitPrice(next);
    const changed = !sameSource(l, f) && after !== before;
    const delta = changed ? lineTotal(next) - lineTotal(l) : 0;
    const absorb = changed && ctx.simple && ctx.counted && delta > 0 && followsCatalogue(l)
      ? absorbing(l, next)
      : null;
    items.push({
      ...base(l, ctx),
      status: changed ? "price" : "ok",
      before,
      after,
      manual: !followsCatalogue(l),
      delta,
      canAbsorb: absorb !== null,
      absorbDiscount: absorb,
    });
  };
  const base = (
    l: Line,
    ctx: { groupId: string | null; room: string; role: CheckRole; counted: boolean; lot: string | null },
  ) => ({
    id: l.id,
    groupId: ctx.groupId,
    name: l.name,
    image: l.image,
    sku: l.sku,
    room: ctx.room,
    role: ctx.role,
    lot: ctx.lot,
    counted: ctx.counted,
    qty: l.qty,
  });
  for (const g of s.groups) {
    const room = rooms.get(g.id) ?? (g.section || "Produits");
    const selected = g.items.find((i) => i.id === g.selected) ?? g.items[0];
    for (const item of g.items) {
      const role: CheckRole = item.id === selected.id ? "retenu" : "alternative";
      const counted = role === "retenu";
      if (item.parts?.length)
        for (const p of item.parts)
          // SAFETY: un produit de lot a les champs d'une ligne.
          visit(p as Line, { groupId: g.id, room, role, counted, lot: item.name, simple: false });
      else visit(item, { groupId: g.id, room, role, counted, lot: null, simple: true });
    }
  }
  for (const e of s.extras) {
    if (e.chargePercent !== null) continue;
    const parent = s.groups.find((g) => g.id === e.parent);
    const room = parent ? (rooms.get(parent.id) ?? (parent.section || "Produits")) : "Prestations";
    const role: CheckRole = e.selected ? "option" : "option-non-cochee";
    if (e.parts?.length)
      for (const p of e.parts)
        // SAFETY: un produit de lot a les champs d'une ligne.
        visit(p as Line, { groupId: parent?.id ?? null, room, role, counted: e.selected, lot: e.name, simple: false });
    else visit(e, { groupId: parent?.id ?? null, room, role, counted: e.selected, lot: null, simple: true });
  }
  const totalBefore = totals(repriceExtras(s)).total;
  const totalAfter = totals(applyCheck(s, snapshot, {}, demoSkus)).total;
  return {
    items,
    counts: {
      ok: items.filter((i) => i.status === "ok").length,
      price: items.filter((i) => i.status === "price").length,
      gone: items.filter((i) => i.status === "gone").length,
    },
    totalBefore,
    totalAfter,
    impact: totalAfter - totalBefore,
  };
}

export type CheckChoice = "update" | "absorb" | "remove" | "keep";

export function applyCheck(
  s: QuoteState,
  snapshot: Snapshot,
  choices: Record<string, CheckChoice>,
  demoSkus?: Set<string>,
): QuoteState {
  const fix = <L extends Line>(l: L): L => {
    const key = catalogueKey(l, demoSkus);
    const f = key && key in snapshot ? snapshot[key] : undefined;
    if (!f) return l;
    if (sameSource(l, f)) return l;
    const next = reprice(l, f);
    if (choices[l.id] === "absorb") {
      const d = absorbing(l, next);
      if (d !== null) return { ...next, discount: d };
    }
    return next;
  };
  const line = <L extends Line>(l: L): L =>
    // SAFETY: un produit de lot a les champs d'une ligne.
    l.parts?.length ? syncLot({ ...l, parts: l.parts.map((p) => fix(p as Line)) }) : fix(l);
  let next: QuoteState = {
    ...s,
    groups: s.groups.map((g) => ({ ...g, items: g.items.map(line) })),
    extras: s.extras.map(line),
  };
  for (const [id, choice] of Object.entries(choices))
    if (choice === "remove") next = removeLine(next, id);
  return repriceExtras(next);
}

export function checkSummary(c: Pick<QuoteCheck, "counts">) {
  const parts: string[] = [];
  if (c.counts.price)
    parts.push(
      c.counts.price === 1 ? "1 prix a changé" : `${c.counts.price} prix ont changé`,
    );
  if (c.counts.gone)
    parts.push(
      c.counts.gone === 1
        ? "1 article n’est plus au catalogue"
        : `${c.counts.gone} articles ne sont plus au catalogue`,
    );
  return parts.join(" et ");
}
