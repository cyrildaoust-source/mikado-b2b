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

/**
 * Vérification du devis (Cyril, 10/12/2026) : ce qui a changé au catalogue
 * depuis que les produits sont entrés dans le devis. Le serveur relit les
 * variantes (`catalogueSnapshot`, price-source.server.ts) ; tout le reste se
 * calcule ici, sur l'état que l'éditeur a sous les yeux, pour que le
 * récapitulatif suive la saisie sans nouvel appel.
 *
 * Rien ne change sans le vendeur : il choisit, ligne par ligne, le nouveau
 * prix ou le prix annoncé au client (une remise client compense la hausse),
 * et pour un article qui n'est plus au catalogue, le retirer ou le remplacer.
 */

/** Prix du catalogue relu pour une variante ; null : plus au catalogue. */
export type Fresh = {
  sourcePrice: number;
  sourceIncludesTax: boolean;
  sourceVatRate: number | null;
};
export type Snapshot = Record<string, Fresh | null>;

export type CheckRole = "retenu" | "alternative" | "option" | "option-non-cochee";
export type CheckItem = {
  /** Identifiant de la ligne (le produit d'un lot a le sien). */
  id: string;
  /** Produit du devis (groupe) auquel la ligne appartient, ou son parent pour une option. */
  groupId: string | null;
  name: string;
  image: string;
  sku: string;
  room: string;
  role: CheckRole;
  /** Lot qui contient ce produit. */
  lot: string | null;
  /** La ligne entre au total du devis (produit retenu, option cochée). */
  counted: boolean;
  qty: number;
  status: "ok" | "price" | "gone";
  /** Prix unitaire public HTVA, avant et après. */
  before: number;
  after: number | null;
  /** Prix saisi à la main (Mikado Deco) : il reste, seul le prix source suit. */
  manual: boolean;
  /** Écart HTVA de la ligne, quantité et remise client comprises. */
  delta: number;
  /** Hausse qu'une remise client peut compenser (ligne simple, comptée). */
  canAbsorb: boolean;
  /** Remise client qui garde le total de la ligne, en %. */
  absorbDiscount: number | null;
};
export type QuoteCheck = {
  items: CheckItem[];
  counts: { ok: number; price: number; gone: number };
  /** Total HTVA du devis aujourd'hui et avec les nouveaux prix. */
  totalBefore: number;
  totalAfter: number;
  impact: number;
};

/** Clé de catalogue d'une ligne : la variante Shopify, ou en démo sa référence. */
export function catalogueKey(
  l: Pick<Line, "variantId" | "sku">,
  demoSkus?: Set<string>,
): string | null {
  if (l.variantId) return l.variantId;
  if (demoSkus && l.sku && demoSkus.has(l.sku)) return `sku:${l.sku}`;
  return null;
}

/** Toutes les clés de catalogue d'un devis, produits des lots compris. */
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

/** Le prix de la ligne suit le catalogue (pas de prix négocié saisi à la main). */
const followsCatalogue = (l: Line) =>
  l.sourcePrice === null || l.price === publicUnitPrice(l);

/** Ligne au prix du catalogue relu. Un prix saisi à la main reste tel quel. */
export function reprice<L extends Line>(l: L, f: Fresh): L {
  const next = { ...l, ...f };
  return followsCatalogue(l)
    ? { ...next, price: publicUnitPrice(next), priceConfirmed: true }
    : next;
}

/** Remise client qui ramène le total de la ligne repricée à son total d'avant. */
function absorbing(before: Line, after: Line): number | null {
  const was = lineTotal(before);
  const full = lineTotal({ ...after, discount: 0 });
  if (full <= was || full <= 0) return null;
  // Deux décimales : la remise de la ligne se saisit au centième.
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
    // Ligne saisie à la main, ou ajoutée depuis la dernière lecture : rien à dire.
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

/** Choix du vendeur pour une ligne signalée. Sans choix : nouveau prix, article gardé. */
export type CheckChoice = "update" | "absorb" | "remove" | "keep";

/**
 * Applique la vérification : nouveaux prix, sauf « absorb » (nouveau prix et
 * remise client qui garde le total) ; « remove » retire l'article. Un article
 * qui n'est plus au catalogue et sans choix reste tel quel : la préparation du
 * PDF le refusera avec son nom.
 */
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

/** Phrase courte du bilan, pour le bandeau et le message de fin. */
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
