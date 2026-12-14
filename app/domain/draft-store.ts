// Constat 59 : copie locale d'une saisie pas encore enregistrée. Gardée sur
// l'appareil (tous les onglets), 7 jours au plus ; une copie partie d'une
// version dépassée n'écrase jamais rien : elle se compare et se récupère
// dans un nouveau devis.
import { quoteSchema, type QuoteState } from "./quote";

export const DRAFT_PREFIX = "mikado-draft:";
export const DRAFT_TTL = 7 * 24 * 3600 * 1000;

export type DraftEntry = { version: number; savedAt: number; state: QuoteState };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export function readEntry(store: Store | null, key: string): DraftEntry | null {
  try {
    const r = JSON.parse(store?.getItem(key) || "null");
    if (!r || typeof r.version !== "number" || typeof r.savedAt !== "number") return null;
    const p = quoteSchema.safeParse(r.state);
    return p.success ? { version: r.version, savedAt: r.savedAt, state: p.data } : null;
  } catch {
    return null;
  }
}

/** false quand l'appareil refuse la copie (stockage plein, navigation privée). */
export function writeEntry(store: Store | null, key: string, entry: DraftEntry): boolean {
  if (!store) return false;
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

/** Copies d'un même devis, un onglet chacune (« base:onglet »), la plus récente d'abord. */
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

/** Retire les copies expirées ou illisibles de l'outil ; rend leur nombre. */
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

/**
 * recovery : même version que le serveur, saisie différente, à restaurer.
 * conflict : la copie part d'une version que le serveur a dépassée.
 */
export function classify(e: DraftEntry | null, version: number, current: QuoteState) {
  if (!e) return "none" as const;
  if (JSON.stringify(e.state) === JSON.stringify(current)) return "none" as const;
  if (e.version === version) return "recovery" as const;
  return e.version < version ? ("conflict" as const) : ("none" as const);
}

/** Différences lisibles entre la copie locale et le devis enregistré. */
export function draftDiff(local: QuoteState, saved: QuoteState): string[] {
  const out: string[] = [];
  for (const [k, label] of [["project", "Projet"], ["client", "Client"], ["note", "Note"]] as const) {
    // SAFETY: un brouillon est un objet JSON ; seules ses clés de premier niveau sont comparées.
    const a = String((local as Record<string, unknown>)[k] ?? "");
    // SAFETY: un brouillon est un objet JSON ; seules ses clés de premier niveau sont comparées.
    const b = String((saved as Record<string, unknown>)[k] ?? "");
    if (a !== b) out.push(`${label} : « ${a || "vide"} » sur cet appareil, « ${b || "vide"} » enregistré`);
  }
  const lines = (s: QuoteState) =>
    new Map(
      [...s.groups.flatMap((g) => g.items.map((i) => ({ ...i, piece: g.section }))), ...s.extras.map((e) => ({ ...e, piece: "" }))].map(
        (l) => [l.id, l] as const,
      ),
    );
  const a = lines(local),
    b = lines(saved);
  for (const [id, l] of a) {
    const o = b.get(id);
    if (!o) out.push(`Seulement sur cet appareil : ${l.name}${l.piece ? ` (${l.piece})` : ""}`);
    else {
      if (o.qty !== l.qty) out.push(`${l.name} : quantité ${l.qty} ici, ${o.qty} enregistrée`);
      if (o.price !== l.price || o.discount !== l.discount) out.push(`${l.name} : prix ou remise différents`);
      if (o.name !== l.name) out.push(`${o.name} : désignation changée ici en « ${l.name} »`);
    }
  }
  for (const [id, l] of b) if (!a.has(id)) out.push(`Seulement dans le devis enregistré : ${l.name}${l.piece ? ` (${l.piece})` : ""}`);
  return out;
}
