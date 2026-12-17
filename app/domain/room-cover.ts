import { chosen, type QuoteState, quoteSections } from "./quote";

type Room = ReturnType<typeof quoteSections>[number];

// Un seul produit à la fois. Les suivants servent de repli si une photo ne charge pas.
// Dans un lot, le prix du lot additionne les quantités et sa photo reprend souvent le premier article.
export function roomPictures(room: Room) {
  const products = room.groups.flatMap((group) => {
    const line = chosen(group);
    return line.parts?.length ? line.parts : [line];
  });
  const images = products.sort((a, b) => b.price - a.price).map((item) => item.image).filter(Boolean);
  return [...new Set(images)];
}

export function setRoomCover(state: QuoteState, id: string, cover?: string): QuoteState {
  const rooms = state.rooms ?? [];
  if (rooms.some((room) => room.id === id)) {
    return { ...state, rooms: rooms.map((room) => room.id === id ? { ...room, cover } : room) };
  }
  // Les anciens devis ont parfois seulement un nom de pièce sur leurs lignes.
  const sections = quoteSections(state, { empty: true });
  if (!cover || sections.length > 50 || !sections.some((section) => section.id === id)) return state;
  if (sections.some((r) => r.id.startsWith("legacy:"))) {
    const ids = new Map(sections.map((r) => [r.id, r.id.startsWith("legacy:") ? crypto.randomUUID() : r.id]));
    return {
      ...state,
      rooms: sections.map((r) => ({
        id: ids.get(r.id)!, title: r.title,
        cover: r.id === id ? cover : rooms.find((previous) => previous.id === r.id)?.cover,
      })),
      groups: sections.flatMap((r) => r.groups.map((g) => ({ ...g, sectionId: ids.get(r.id)! }))),
    };
  }
  return { ...state, rooms: sections.map((section) =>
    rooms.find((r) => r.id === section.id) ?? {
      id: section.id, title: section.title, cover: section.id === id ? cover : undefined,
    }) };
}
