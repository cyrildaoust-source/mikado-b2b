import { UNASSIGNED_ROOM } from "./add-target";
import { translate } from "../i18n/core";
import { quoteSections, repriceExtras, type Line, type QuoteState } from "./quote";

// Une sélection multiple donne une ligne indépendante par pièce. On valide
// toutes les destinations avant de modifier le devis et on enregistre une fois.
export function distributeProducts(state: QuoteState, items: Line[], ids: string[]) {
  const rooms = quoteSections(state, { empty: true });
  const pending = rooms.find((r) => r.id === UNASSIGNED_ROOM) ?? {
    id: UNASSIGNED_ROOM, title: translate(state.language, "À répartir"),
  };
  const targets = ids.length ? [...new Set(ids)].map((id) => {
    const room = rooms.find((r) => r.id === id && r.id !== UNASSIGNED_ROOM);
    if (!room) throw Error("Cette pièce n'est plus dans le devis. Rechargez la page.");
    return room;
  }) : [pending];
  const groups = targets.flatMap((room) => items.map((item) => {
    const line = { ...item, id: crypto.randomUUID() };
    return {
      id: crypto.randomUUID(),
      section: room.title,
      sectionId: room.id.startsWith("legacy:") ? "" : room.id,
      selected: line.id,
      syncQty: true,
      items: [line],
    };
  }));
  return {
    state: repriceExtras({ ...state, groups: [...state.groups, ...groups] }),
    lines: groups.flatMap((g) => g.items),
  };
}
