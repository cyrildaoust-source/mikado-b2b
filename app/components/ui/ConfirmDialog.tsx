import type { ReactNode } from "react";
import { useT } from "../../i18n/react";
import { Modal } from "../quote/Modal";

/**
 * Confirmation d'un geste qui a un effet hors de l'écran : un e-mail part,
 * un lien client se ferme, une signature est annulée, un envoi part chez
 * Mikado Deco. Le texte dit ce qui part et à qui ; le bouton répète le verbe.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel,
  busy = false,
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  /** Libellé du refus, quand « Annuler » prêterait à confusion. */
  cancelLabel?: string;
  busy?: boolean;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <Modal title={title} onClose={onClose} className="confirm-dialog">
      {children && <div className="confirm-dialog-body">{children}</div>}
      <div className="modal-actions">
        <button type="button" className="secondary" onClick={onClose}>
          {cancelLabel ?? t("Annuler")}
        </button>
        <button
          type="button"
          className={danger ? "primary danger" : "primary"}
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
