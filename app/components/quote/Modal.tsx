import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "../../i18n/react";
export function Modal({
  title,
  children,
  onClose,
  wide = false,
  className = "",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    // Sur écran tactile on le laisse : le clavier masquerait la fenêtre.
    if (matchMedia("(pointer: fine)").matches)
      dialog
        ?.querySelector<HTMLElement>(
          'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not(:disabled), textarea:not(:disabled)',
        )
        ?.focus();
    return () => {
      dialog?.close();
      if (!opener?.isConnected) return;
      const menu = opener.closest("details:not([open])");
      (menu?.querySelector<HTMLElement>("summary") ?? opener).focus({
        preventScroll: true,
      });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={
        [wide ? "wide-dialog" : "", className].filter(Boolean).join(" ") ||
        undefined
      }
      onCancel={onClose}
      aria-label={title}
    >
      <header className="modal-head">
        <h2>{title}</h2>
        <button type="button" onClick={onClose} aria-label={t("Fermer")}>
          {t("Fermer")}
        </button>
      </header>
      {children}
    </dialog>
  );
}
