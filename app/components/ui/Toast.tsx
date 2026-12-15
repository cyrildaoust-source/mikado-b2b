import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation } from "react-router";
import { useT } from "../../i18n/react";
import { UNDO_MS, useAutoDismiss } from "../useAutoDismiss";

export type Toast = { id: number; message: string; undo?: () => void; path: string };
type Show = (message: string, undo?: () => void) => void;

const ToastContext = createContext<Show>(() => {});

/** Message passager en bas de l'écran, avec « Annuler » pour un geste réversible. */
export function useToast(): Show {
  return useContext(ToastContext);
}

/**
 * Un message vit sur la page qui l'a montré (relecture du 15/12/2026) : son
 * « Annuler » agit sur un écran qui n'existe plus une fois la page quittée.
 */
export function toastOnPage(toast: Toast | null, pathname: string): Toast | null {
  return toast && toast.path === pathname ? toast : null;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const path = useRef(pathname);
  path.current = pathname;
  const [toast, setToast] = useState<Toast | null>(null);
  const show = useCallback<Show>(
    (message, undo) => setToast({ id: Date.now(), message, undo, path: path.current }),
    [],
  );
  // Mise à jour par fonction : un message montré par la nouvelle page dans
  // le même rendu reste.
  useEffect(() => setToast((current) => toastOnPage(current, pathname)), [pathname]);
  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastView toast={toastOnPage(toast, pathname)} onClose={() => setToast(null)} />
    </ToastContext.Provider>
  );
}

function ToastView({
  toast,
  onClose,
}: {
  toast: Toast | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const pause = useAutoDismiss(toast?.id ?? null, onClose, toast?.undo ? UNDO_MS : 4000);
  return (
    <div className="toast-region" role="status" aria-live="polite">
      {toast && (
        <div className="app-toast" {...pause}>
          <span>{toast.message}</span>
          {toast.undo && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                const undo = toast.undo;
                onClose();
                undo?.();
              }}
            >
              {t("Annuler")}
            </button>
          )}
          <button
            type="button"
            className="app-toast-close"
            aria-label={t("Fermer")}
            onClick={onClose}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
