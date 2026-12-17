import { documentImage } from "./document-image";
import { chosen, type QuoteState, quoteSections } from "./quote";

type Scene = { url: string; altText?: string | null; width: number; height: number };
type Room = ReturnType<typeof quoteSections>[number];

export function bestScene(media: (Scene | null | undefined)[]) {
  // La première image est la couverture catalogue. Écarter aussi les
  // variantes détourées et les documents techniques placés plus loin.
  const candidates = media.slice(1).flatMap((image) => {
    if (!image || !documentImage(image.url) || image.width < 480 || !image.height) return [];
    const path = image.url.split("?")[0];
    const label = `${path} ${image.altText ?? ""}`;
    if (/\.png$|(?:_eg|_pack)\./i.test(path) ||
      /packshot|transparent|swatch|technical|dessin|sch[eé]ma|dimensions?|drawing|d[eé]tail|nuancier/i.test(label)) return [];
    const editorial = /ambiance|lifestyle|homestory|fullbleed|showroom|in.situ|_lf_|interior|mise.en.sc[eè]ne|editorial/i.test(label);
    const ratio = image.width / image.height;
    if ((!editorial && ratio < 1.2) || ratio > 2.8) return [];
    return [{ url: image.url, score: (editorial ? 2 : 0) + Math.min(1.8, ratio) }];
  });
  return candidates.sort((a, b) => b.score - a.score)[0]?.url;
}

export function roomProducts(room: Room) {
  return room.groups.flatMap((group) => {
    const line = chosen(group);
    return [line, ...(line.parts ?? [])];
  });
}

export function roomPicture(room: Room, scenes: Record<string, string>) {
  const items = roomProducts(room);
  const scene = items.map((item) => item.variantId ? documentImage(scenes[item.variantId]) : "").find(Boolean);
  const images = items.map((item) => documentImage(item.image)).filter(Boolean);
  return { scene, images };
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
