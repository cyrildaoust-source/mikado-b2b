import { useCallback, useEffect, useRef, useState } from "react";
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
  const [{ state, mark }, setEdit] = useState(() => ({
      state: quoteSchema.parse(JSON.parse(initial)),
      mark: 0,
    })),
    [dirty, setDirty] = useState(false),
    [recovery, setRecovery] = useState<Found | null>(null),
    [conflict, setConflict] = useState<Found | null>(null),
    [storageError, setStorageError] = useState(false),
    [lastSync, setLastSync] = useState<string | null>(savedAt);
  // Compte des modifications : « Annuler » sait si le devis a bougé depuis un geste.
  const revision = useRef(0);
  const own = useRef<string | null>(null);
  // « Annuler » peut rappeler change après la fin d'un enregistrement.
  const latestVersion = useRef(version);
  const editedFromVersion = useRef<number | null>(null);
  // Lire au départ de la requête, même si le minuteur a été créé
  // dans le rendu qui vient de recevoir la réponse précédente.
  const baseVersion = () => editedFromVersion.current ?? latestVersion.current;
  const scannedBase = useRef<string | null>(null);
  useEffect(() => {
    latestVersion.current = version;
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
  const keep = useCallback(() => {
    if (!dirty || editedFromVersion.current === null) return false;
    const ok = !!own.current && writeEntry(storage(), own.current, {
      version: editedFromVersion.current, savedAt: Date.now(), state,
    });
    setStorageError(!ok);
    return ok;
  }, [dirty, state]);
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(keep, 300);
    window.addEventListener("pagehide", keep);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pagehide", keep);
    };
  }, [dirty, keep, version]);
  useBeforeUnload((e) => {
    if (dirty && editedFromVersion.current !== null) {
      keep();
      e.preventDefault();
      e.returnValue = "";
    }
  });
  function change(next: QuoteState | ((s: QuoteState) => QuoteState)) {
    if (editedFromVersion.current === null) editedFromVersion.current = latestVersion.current;
    // La révision voyage avec le contenu, même si React diffère son rendu.
    const mark = ++revision.current;
    setEdit(({ state }) => ({
      state: repriceExtras(next instanceof Function ? next(state) : next),
      mark,
    }));
    setDirty(true);
  }
  const dropOwn = () => own.current && removeEntry(storage(), own.current);
  return {
    state,
    mark,
    dirty,
    change,
    keep,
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
      latestVersion.current = v;
      editedFromVersion.current = v;
      setLastSync(new Date().toISOString());
    },
    saved: (v = version) => {
      latestVersion.current = v;
      editedFromVersion.current = null;
      setDirty(false);
      setLastSync(new Date().toISOString());
      dropOwn();
    },
    discard: () => {
      editedFromVersion.current = null;
      setEdit({ state: quoteSchema.parse(JSON.parse(initial)), mark: ++revision.current });
      setDirty(false);
      dropOwn();
    },
    /** Nombre de modifications depuis l'ouverture. */
    revision: () => revision.current,
  };
}
