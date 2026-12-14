import { useEffect, useRef, useState } from "react";
import { useBeforeUnload } from "react-router";
import {
  quoteSchema,
  repriceExtras,
  type QuoteState,
} from "../../domain/quote";
import {
  classify,
  entriesFor,
  removeEntry,
  sweep,
  writeEntry,
  type DraftEntry,
} from "../../domain/draft-store";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function tabId() {
  try {
    let t = window.sessionStorage.getItem("mikado-tab");
    if (!t) {
      t = Math.random().toString(36).slice(2, 10);
      window.sessionStorage.setItem("mikado-tab", t);
    }
    return t;
  } catch {
    return "onglet";
  }
}

type Found = DraftEntry & { key: string };

export function useDraft(
  initial: string,
  base: string | null,
  version: number,
  savedAt: string | null = null,
) {
  const [state, setState] = useState(() =>
      quoteSchema.parse(JSON.parse(initial)),
    ),
    [dirty, setDirty] = useState(false),
    [recovery, setRecovery] = useState<Found | null>(null),
    [conflict, setConflict] = useState<Found | null>(null),
    [storageError, setStorageError] = useState(false),
    [lastSync, setLastSync] = useState<string | null>(savedAt),
    [undo, setUndo] = useState<QuoteState | null>(null);
  const own = useRef<string | null>(null);
  const editedFromVersion = useRef<number | null>(null);
  const baseVersion = editedFromVersion.current ?? version;
  const scannedBase = useRef<string | null>(null);
  useEffect(() => {
    if (!base) return;
    own.current = `${base}:${tabId()}`;
    const recoverOwnCopy = scannedBase.current !== base;
    scannedBase.current = base;
    const store = storage();
    sweep(store);
    const current = quoteSchema.parse(JSON.parse(initial));
    for (const { key, entry } of entriesFor(store, base)) {
      if (!recoverOwnCopy && key === own.current) continue;
      const kind = classify(entry, version, current);
      if (kind === "recovery") return setRecovery({ ...entry, key });
      if (kind === "conflict") return setConflict({ ...entry, key });
      removeEntry(store, key);
    }
  }, [base, version]);
  useEffect(() => {
    if (!dirty || !own.current) return;
    const key = own.current;
    const t = setTimeout(() => {
      setStorageError(!writeEntry(storage(), key, { version: editedFromVersion.current ?? version, savedAt: Date.now(), state }));
    }, 300);
    return () => clearTimeout(t);
  }, [state, dirty, version]);
  useBeforeUnload((e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  function change(
    next: QuoteState | ((s: QuoteState) => QuoteState),
    reversible = false,
  ) {
    if (editedFromVersion.current === null) editedFromVersion.current = version;
    if (!reversible) setUndo(null);
    setState((s) => {
      if (reversible) setUndo(s);
      return repriceExtras(typeof next === "function" ? next(s) : next);
    });
    setDirty(true);
  }
  const dropOwn = () => own.current && removeEntry(storage(), own.current);
  return {
    state,
    dirty,
    change,
    recovery: recovery?.state ?? null,
    conflict,
    storageError,
    lastSync,
    restore: () => {
      if (recovery) {
        change(recovery.state);
        removeEntry(storage(), recovery.key);
      }
      setRecovery(null);
    },
    ignore: () => {
      for (const f of [recovery, conflict]) if (f) removeEntry(storage(), f.key);
      setRecovery(null);
      setConflict(null);
    },
    baseVersion,
    rebase: (v: number) => {
      editedFromVersion.current = v;
      setLastSync(new Date().toISOString());
    },
    saved: () => {
      editedFromVersion.current = null;
      setDirty(false);
      setLastSync(new Date().toISOString());
      dropOwn();
    },
    discard: () => {
      editedFromVersion.current = null;
      setState(quoteSchema.parse(JSON.parse(initial)));
      setDirty(false);
      setUndo(null);
      dropOwn();
    },
    undo: undo
      ? () => {
          change(undo);
          setUndo(null);
        }
      : null,
    undoToken: undo,
    dismissUndo: () => setUndo(null),
  };
}
