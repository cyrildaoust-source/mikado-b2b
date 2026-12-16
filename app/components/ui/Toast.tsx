import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
const ToastDisplay = lazy(() => import("./ToastDisplay"));

export type Toast = { message: string; path: string };

type Pending = { notice: Toast; undo?: () => void };

type Show = (message: string, undo?: () => void) => void;

const ToastContext = createContext<Show>(() => {});

export function useToast(): Show {
  return useContext(ToastContext);
}

export function toastOnPage(toast: Toast | null, pathname: string): Toast | null {
  return toast?.path === pathname ? toast : null;
}

type Key = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "isComposing" | "repeat" | "defaultPrevented">;

export function isToastUndo(e: Key): boolean {
  return (
    e.key.toLowerCase() === "z" &&
    e.metaKey !== e.ctrlKey &&
    !e.shiftKey && !e.altKey && !e.isComposing && !e.repeat && !e.defaultPrevented
  );
}

export function takeToast(active: { current: Pending | null }, expected: Toast): Pending | null {
  const pending = active.current;

  if (pending?.notice !== expected) return null;
  active.current = null;

  return pending;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const path = useRef(pathname);
  const active = useRef<Pending | null>(null);
  const [notice, setNotice] = useState<Toast | null>(null);
  path.current = pathname;

  const show = useCallback<Show>((message, undo) => {
    if (path.current !== pathname) return;
    const next = { message, path: pathname };
    active.current = { notice: next, undo };
    setNotice(next);
  }, [pathname]);

  const dismiss = useCallback((target: Toast, revert: boolean) => {
    if (path.current !== target.path) return;
    const pending = takeToast(active, target);
    if (!pending) return;
    setNotice(null);
    if (revert) pending.undo?.();
  }, []);

  useEffect(() => {
    if (!notice || active.current?.notice !== notice) return;
    if (notice.path !== pathname) {
      takeToast(active, notice);
      setNotice((current) => toastOnPage(current, pathname));
      return;
    }
    if (!active.current.undo || document.querySelector(".mbe, .cn-editor")) return;
    const onKey = (e: KeyboardEvent) => {
      if (active.current?.notice !== notice || path.current !== notice.path || !isToastUndo(e)) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable], [role="textbox"], [role="combobox"]')) return;
      if (document.querySelector('dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      e.preventDefault();
      dismiss(notice, true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notice, pathname, dismiss]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {notice && notice.path === pathname && (
        <Suspense fallback={null}>
          <ToastDisplay notice={notice} reversible={!!active.current?.undo} dismiss={dismiss} />
        </Suspense>
      )}
    </ToastContext.Provider>
  );
}
