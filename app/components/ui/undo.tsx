/**
 * Annulation des actions réversibles (audit, constat 2) : toast « … · Annuler »
 * de 8 s et Cmd+Z / Ctrl+Z hors champ de saisie. La pile vit dans
 * app/lib/undo.ts ; l'envoi inverse part d'ici, par UndoHost (monté dans
 * app/routes/app.tsx), même si l'écran de l'action a changé depuis.
 */
import { useEffect, useRef, type ReactNode } from "react";
import {
  useFetcher,
  useSubmit,
  type FetcherWithComponents,
} from "react-router";
import {
  isFailure,
  isUndoShortcut,
  undoRegistry,
  type UndoAction,
  type UndoEntry,
} from "../../lib/undo";
import { useT } from "../../i18n/react";
import { toast } from "sonner";

export const UNDO_TOAST_MS = 8000;
const UNDO_FETCHER = "annulation";

type Runner = (entry: UndoEntry) => void;
let runner: Runner | null = null;
let undoText = "Annuler";

/** Annule une entrée précise (bouton du toast) ou la dernière (Cmd+Z). */
export function undoLast(id?: string): boolean {
  const entry = id ? undoRegistry.take(id) : undoRegistry.pop();
  if (!entry || !runner) return false;
  runner(entry);
  return true;
}

/** Inscrit une action faite et montre le toast « label · Annuler ». */
export function registerUndo(action: UndoAction): UndoEntry {
  const entry = undoRegistry.push(action);
  toast(toastTitle(action), {
    id: entry.id,
    duration: UNDO_TOAST_MS,
    action: { label: undoText, onClick: () => undoLast(entry.id) },
  });
  return entry;
}

/** Libellé du toast, le nom de l'objet (`subject`) en gras. */
function toastTitle({ label, subject }: UndoAction): ReactNode {
  const at = subject ? label.indexOf(subject) : -1;
  if (!subject || at < 0) return label;
  return (
    <span>
      {label.slice(0, at)}
      <strong className="font-semibold">{subject}</strong>
      {label.slice(at + subject.length)}
    </span>
  );
}

/** Hôte : envoie les actions inverses et écoute Cmd+Z. Une seule fois, dans app.tsx. */
export function UndoHost() {
  const { t } = useT();
  const submit = useSubmit();
  const fetcher = useFetcher({ key: UNDO_FETCHER });
  const pending = useRef<UndoEntry | null>(null);
  undoText = t("Annuler");
  useEffect(() => {
    runner = (entry) => {
      pending.current = entry;
      toast.dismiss(entry.id);
      void submit(entry.data, {
        method: "post",
        action: entry.action,
        navigate: false,
        fetcherKey: UNDO_FETCHER,
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (!isUndoShortcut(e) || !undoRegistry.peek()) return;
      e.preventDefault();
      undoLast();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      runner = null;
      document.removeEventListener("keydown", onKey);
    };
  }, [submit]);
  useEffect(() => {
    const entry = pending.current;
    if (fetcher.state !== "idle" || !entry) return;
    pending.current = null;
    const data = fetcher.data as { error?: string } | undefined;
    if (isFailure(data))
      toast.error(data?.error || t("L'annulation n'a pas abouti."));
    else toast.success(t("Annulé : {label}", { label: entry.label }));
  }, [fetcher.state, fetcher.data, t]);
  return null;
}

/**
 * Après un envoi réussi d'un fetcher, inscrit l'action inverse que `make`
 * déduit des champs envoyés (`null` : rien à annuler).
 *
 *   const f = useFetcher();
 *   useUndoAfter(f, (fd) => fd.get("done") === "1"
 *     ? { label: "Arrivé chez Mikado", action: "/app/suivi", data: {…, done: "0"} }
 *     : null);
 */
export function useUndoAfter(
  fetcher: Pick<FetcherWithComponents<unknown>, "state" | "formData" | "data">,
  make: (sent: FormData) => UndoAction | null,
) {
  useSettled(fetcher.state, fetcher.formData, fetcher.data, make);
}

/** Même chose pour un envoi suivi par état, données et champs envoyés. */
export function useSettled(
  state: "idle" | "submitting" | "loading",
  formData: FormData | undefined,
  data: unknown,
  make: (sent: FormData) => UndoAction | null,
) {
  const sent = useRef<FormData | null>(null);
  const makeRef = useRef(make);
  makeRef.current = make;
  if (state !== "idle" && formData) sent.current = formData;
  useEffect(() => {
    if (state !== "idle" || !sent.current) return;
    const fd = sent.current;
    sent.current = null;
    if (isFailure(data)) return;
    const action = makeRef.current(fd);
    if (action) registerUndo(action);
  }, [state, data]);
}
