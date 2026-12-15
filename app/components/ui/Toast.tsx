import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useT } from "../../i18n/react";
import { UNDO_MS, useAutoDismiss } from "../useAutoDismiss";

type Toast = { id: number; message: string; undo?: () => void };
type Show = (message: string, undo?: () => void) => void;

const ToastContext = createContext<Show>(() => {});

/** Message passager en bas de l'écran, avec « Annuler » pour un geste réversible. */
export function useToast(): Show {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const show = useCallback<Show>(
    (message, undo) => setToast({ id: Date.now(), message, undo }),
    [],
  );
  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastView toast={toast} onClose={() => setToast(null)} />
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
        <div className="catalogue-toast app-toast" {...pause}>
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
            className="catalogue-toast-close"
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
