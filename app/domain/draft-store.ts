// Constat 59 : copie locale d'une saisie pas encore enregistrée. Gardée sur
// l'appareil (tous les onglets), 7 jours au plus ; une copie partie d'une
// version dépassée n'écrase jamais rien : elle se compare et se récupère
// dans un nouveau devis.
import { z } from "zod";
import { decodeJson } from "./json-tree";
import { localDraftSchema, quoteSections, type QuoteState } from "./quote";
import { translate, type Lang } from "../i18n/core";

export const DRAFT_PREFIX = "mikado-draft:";
export const DRAFT_TTL = 7 * 24 * 3600 * 1000;

export type DraftEntry = { version: number; savedAt: number; state: QuoteState };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** Brouillon gardé : version et date en nombres, devis conforme au schéma. */
const entrySchema = z.object({ version: z.number(), savedAt: z.number(), state: localDraftSchema });

export function readEntry(store: Store | null, key: string): DraftEntry | null {
  let raw: string | null;
  try {
    raw = store?.getItem(key) ?? null;
  } catch {
    return null;
  }
  const p = entrySchema.safeParse(decodeJson(raw || "null"));
  return p.success ? p.data : null;
}

export function writeEntry(store: Store | null, key: string, entry: DraftEntry): boolean {
  // Ne pas remplacer une copie récupérable par une saisie impossible à relire.
  if (!store || !entrySchema.safeParse(entry).success) return false;
  try {
    store.setItem(key, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

export function removeEntry(store: Store | null, key: string) {
  try {
    store?.removeItem(key);
  } catch {}
}

export function entriesFor(store: Store | null, base: string): { key: string; entry: DraftEntry }[] {
  if (!store) return [];
  const out: { key: string; entry: DraftEntry }[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k !== base && !k?.startsWith(`${base}:`)) continue;
      const entry = readEntry(store, k);
      if (entry) out.push({ key: k, entry });
    }
  } catch {}
  return out.sort((a, b) => b.entry.savedAt - a.entry.savedAt);
}

export function sweep(store: Store | null, now = Date.now()): number {
  if (!store) return 0;
  const gone: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k?.startsWith(DRAFT_PREFIX)) continue;
      const e = readEntry(store, k);
      if (!e || now - e.savedAt > DRAFT_TTL) gone.push(k);
    }
  } catch {
    return 0;
  }
  for (const k of gone) removeEntry(store, k);
  return gone.length;
}

export function classify(e: DraftEntry | null, version: number, current: QuoteState) {
  if (!e) return "none" as const;
  if (JSON.stringify(e.state) === JSON.stringify(current)) return "none" as const;
  if (e.version === version) return "recovery" as const;
  return e.version < version ? ("conflict" as const) : ("none" as const);
}

export function draftDiff(local: QuoteState, saved: QuoteState, lang: Lang = "fr"): string[] {
  const out: string[] = [];
  for (const [k, label] of [["project", "Projet"], ["client", "Client"], ["note", "Note"]] as const) {
    const a = String(local[k] ?? "");
    const b = String(saved[k] ?? "");
    if (a !== b) out.push(`${label} : « ${a || "vide"} » sur cet appareil, « ${b || "vide"} » enregistré`);
  }
  const contents = (s: QuoteState) => {
    const rooms = quoteSections(s, { empty: true });
    const lines = rooms.flatMap((room) =>
      room.groups.flatMap((g, index) =>
        g.items.map((i) => ({ ...i, piece: room.title, position: index + 1 })),
      ),
    );
    lines.push(...s.extras.map((e) => ({ ...e, piece: "", position: 0 })));
    return {
      order: rooms.map((room) => room.title).join(" → "),
      lines: new Map(lines.map((l) => [l.id, l])),
    };
  };
  const { order, lines: a } = contents(local);
  const { order: savedOrder, lines: b } = contents(saved);
  if (order !== savedOrder)
    out.push(translate(lang, "Pièces sur cet appareil ({local}) et dans le devis enregistré ({saved})", {
      local: order || "—", saved: savedOrder || "—",
    }));
  for (const [id, l] of a) {
    const o = b.get(id);
    if (!o) out.push(`Seulement sur cet appareil : ${l.name}${l.piece ? ` (${l.piece})` : ""}`);
    else {
      if (l.position && o.position && (l.piece !== o.piece || l.position !== o.position))
        out.push(translate(lang, "{name} se trouve en position {position} dans « {room} » ici et en position {savedPosition} dans « {savedRoom} » dans le devis enregistré.", {
          name: l.name, position: l.position, room: l.piece, savedPosition: o.position, savedRoom: o.piece,
        }));
      if (o.qty !== l.qty) out.push(`${l.name} : quantité ${l.qty} ici, ${o.qty} enregistrée`);
      if (o.price !== l.price || o.discount !== l.discount) out.push(`${l.name} : prix ou remise différents`);
      if (o.name !== l.name) out.push(`${o.name} : désignation changée ici en « ${l.name} »`);
    }
  }
  for (const [id, l] of b) if (!a.has(id)) out.push(`Seulement dans le devis enregistré : ${l.name}${l.piece ? ` (${l.piece})` : ""}`);
  return out;
}
