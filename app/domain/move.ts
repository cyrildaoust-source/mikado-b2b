import { optionsOf, quoteSections, type Line, type QuoteState } from "./quote";

type Group = QuoteState["groups"][number];

export type DropTarget =
  | { kind: "section"; sectionId: string; title: string }
  | { kind: "group"; groupId: string };

export type DragSource =
  { kind: "group"; groupId: string } | { kind: "line"; lineId: string };

const MAX_ITEMS = 20;

export function canAttach(s: QuoteState, group: Group) {
  const [line] = group.items;
  return group.items.length === 1 && !line.parts && !line.pendingQuote &&
    !optionsOf(s, group.id).length;
}

/** Un changement de rôle conserve la ligne complète, y compris les mesures,
 * la référence et la photo. Une nouvelle option reste à cocher explicitement. */
export function reclassifyLine(
  s: QuoteState,
  id: string,
  parent: string,
  role: "variant" | "option",
): QuoteState {
  const to = s.groups.find((g) => g.id === parent);
  if (!to || to.items[0].pendingQuote) return s;
  const from = s.groups.find((g) => g.items.some((i) => i.id === id));
  let line: Line;
  let groups = s.groups;
  let extras = s.extras;
  if (from) {
    const item = from.items.find((i) => i.id === id);
    if (!item || item.parts || item.pendingQuote) return s;
    line = item;
    if (from === to) {
      if (role !== "option" || from.items[0] === item) return s;
      groups = groups.map((g) => g !== from ? g : {
        ...g,
        items: g.items.filter((i) => i !== item),
        selected: g.selected === id ? g.items[0].id : g.selected,
      });
    } else {
      if (!canAttach(s, from) || from.sectionId !== to.sectionId) return s;
      groups = groups.filter((g) => g !== from);
    }
  } else {
    const extra = extras.find((e) => e.id === id && e.parent === parent);
    if (!extra || role !== "variant" || extra.chargePercent != null || extra.deliveryFee || extra.parts) return s;
    const { selected: _selected, parent: _parent, ...item } = extra;
    line = item;
    extras = extras.filter((e) => e !== extra);
  }
  if (role === "option") {
    if (extras.length >= 100) return s;
    return { ...s, groups, extras: [...extras, { ...line, parent, selected: false }] };
  }
  if (to.items.length >= MAX_ITEMS) return s;
  return {
    ...s,
    extras,
    groups: groups.map((g) => g !== to ? g : {
      ...g, items: [...g.items, line],
      syncQty: g.syncQty && g.items[0].qty === line.qty,
    }),
  };
}

export function dropOnQuote(
  s: QuoteState,
  source: DragSource,
  target: DropTarget,
): QuoteState {
  const from =
    source.kind === "group"
      ? s.groups.find((g) => g.id === source.groupId)
      : s.groups.find((g) => g.items.some((i) => i.id === source.lineId));
  if (!from) return s;
  if (target.kind === "group" && (from.items[0].pendingQuote ||
      s.groups.find((g) => g.id === target.groupId)?.items[0].pendingQuote)) return s;

  if (source.kind === "group" && target.kind === "section") {
    if (from.sectionId === target.sectionId) return s;
    const moved: Group = {
      ...from,
      sectionId: target.sectionId,
      section: target.title,
    };
    return {
      ...s,
      groups: insertInSection(
        // Sans ordre explicite, c'est le premier produit qui place sa pièce.
        // Regrouper avant le retrait évite de décaler toute la pièce.
        quoteSections(s).flatMap((room) => room.groups.filter((g) => g !== from)),
        moved,
      ),
    };
  }

  if (source.kind === "group" && target.kind === "group") {
    const to = s.groups.find((g) => g.id === target.groupId);
    if (!to || to === from) return s;
    if (to.items.length + from.items.length > MAX_ITEMS) return s;
    const items = from.items.map((i) => ({
      ...i,
      qty: to.syncQty ? to.items[0].qty : i.qty,
    }));
    return {
      ...s,
      groups: s.groups
        .filter((g) => g !== from)
        .map((g) => (g === to ? { ...g, items: [...g.items, ...items] } : g)),
      extras: reparent(s, from.id, to.id),
    };
  }

  // Une seule ligne (alternative) : on la retire de son groupe.
  // SAFETY: hors déplacement de groupe, la source porte toujours lineId.
  const lineId = (source as { lineId: string }).lineId;
  const line = from.items.find((i) => i.id === lineId)!;
  const rest = from.items.filter((i) => i.id !== lineId);
  const left: Group | null = rest.length
    ? {
        ...from,
        items: rest,
        selected: from.selected === lineId ? rest[0].id : from.selected,
      }
    : null;

  if (target.kind === "group") {
    const to = s.groups.find((g) => g.id === target.groupId);
    if (!to || to === from || to.items.length >= MAX_ITEMS) return s;
    const added = { ...line, qty: to.syncQty ? to.items[0].qty : line.qty };
    return {
      ...s,
      groups: s.groups.flatMap((g) =>
        g === from
          ? left
            ? [left]
            : []
          : g === to
            ? [{ ...g, items: [...g.items, added] }]
            : [g],
      ),
      extras: left ? s.extras : reparent(s, from.id, to.id),
    };
  }

  if (!left && from.sectionId === target.sectionId) return s;
  const created: Group = {
    id: newId(),
    sectionId: target.sectionId,
    section: target.title,
    selected: line.id,
    syncQty: true,
    items: [line],
  };
  const groups = s.groups.flatMap((g) =>
    g === from ? (left ? [left] : []) : [g],
  );
  return {
    ...s,
    groups: insertInSection(groups, created),
    extras: left ? s.extras : reparent(s, from.id, created.id),
  };
}

function reparent(s: QuoteState, from: string, to: string) {
  return s.extras.map((e) => (e.parent === from ? { ...e, parent: to } : e));
}

function insertInSection(groups: Group[], group: Group) {
  const last = groups.reduce(
    (at, g, i) => (g.sectionId === group.sectionId ? i : at),
    -1,
  );
  const out = [...groups];
  if (last >= 0) out.splice(last + 1, 0, group);
  else out.push(group);
  return out;
}

function newId() {
  return (
    globalThis.crypto?.randomUUID?.() ?? `g-${Date.now()}-${Math.random()}`
  );
}
