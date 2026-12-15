/**
 * Registre d'annulation côté client (audit, constat 2) : la pile des dernières
 * actions réversibles, chacune avec son action inverse (un envoi POST vers une
 * route existante : `done: "0"`, `toggle`, `release`…). Le toast « Annuler » et
 * Cmd+Z / Ctrl+Z lisent cette pile. Une action à effet externe définitif
 * (e-mail parti, paiement noté) n'y entre jamais : la modale la protège.
 *
 * Module sans React ni navigateur, testé seul (tests/undo.test.ts).
 */

/** Action inverse : un envoi POST vers une route, avec ses champs. */
export type UndoAction = {
  /** Texte court du toast, au passé : « Commandé chez Vitra ». */
  label: string;
  /**
   * Nom de l'objet touché, en gras dans le toast (« **&Tradition** masquée
   * pour les architectes », Todoist, Quicken). Il doit figurer dans `label`.
   */
  subject?: string;
  /** Route qui reçoit l'envoi inverse : « /app/suivi ». */
  action: string;
  /** Champs envoyés tels quels. */
  data: Record<string, string>;
};

export type UndoEntry = UndoAction & { id: string; at: number };

export type UndoRegistry = {
  push(action: UndoAction): UndoEntry;
  /** Dernière entrée encore valable, retirée de la pile. */
  pop(): UndoEntry | null;
  /** Dernière entrée encore valable, laissée dans la pile. */
  peek(): UndoEntry | null;
  /** Retire une entrée précise (bouton « Annuler » d'un toast). */
  take(id: string): UndoEntry | null;
  clear(): void;
  size(): number;
  subscribe(listener: () => void): () => void;
};

export function createUndoRegistry({
  max = 10,
  ttl = 10 * 60_000,
  now = () => Date.now(),
}: { max?: number; ttl?: number; now?: () => number } = {}): UndoRegistry {
  let stack: UndoEntry[] = [];
  let seq = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  // Une action trop ancienne ne s'annule plus d'un raccourci : l'écran a changé.
  const prune = () => {
    const limit = now() - ttl;
    const kept = stack.filter((e) => e.at >= limit);
    if (kept.length !== stack.length) stack = kept;
  };
  return {
    push(action) {
      const entry: UndoEntry = {
        ...action,
        data: { ...action.data },
        id: `u${++seq}`,
        at: now(),
      };
      stack = [...stack, entry].slice(-max);
      emit();
      return entry;
    },
    pop() {
      prune();
      const last = stack.at(-1) ?? null;
      if (last) {
        stack = stack.slice(0, -1);
        emit();
      }
      return last;
    },
    peek() {
      prune();
      return stack.at(-1) ?? null;
    },
    take(id) {
      prune();
      const found = stack.find((e) => e.id === id) ?? null;
      if (found) {
        stack = stack.filter((e) => e.id !== id);
        emit();
      }
      return found;
    },
    clear() {
      stack = [];
      emit();
    },
    size() {
      prune();
      return stack.length;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Registre de l'onglet. */
export const undoRegistry = createUndoRegistry();

/**
 * Cmd+Z / Ctrl+Z hors champ de saisie : la saisie garde son propre Annuler.
 * Maj+Cmd+Z (rétablir) n'est pas pris.
 */
export function isUndoShortcut(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: unknown;
}): boolean {
  if (e.key.toLowerCase() !== "z" || e.shiftKey || e.altKey) return false;
  if (!(e.metaKey || e.ctrlKey)) return false;
  return !isTypingTarget(e.target);
}

export function isTypingTarget(target: unknown): boolean {
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    type?: string;
  } | null;
  if (!el || typeof el.tagName !== "string") return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const kind = (el.type || "text").toLowerCase();
  return ![
    "button",
    "submit",
    "reset",
    "checkbox",
    "radio",
    "range",
    "color",
    "file",
    "image",
  ].includes(kind);
}

/** Réponse d'action en erreur : `{ error: "…" }` ou `{ ok: false }`. */
export function isFailure(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const d = data as { error?: unknown; ok?: unknown };
  return Boolean(d.error) || d.ok === false;
}
