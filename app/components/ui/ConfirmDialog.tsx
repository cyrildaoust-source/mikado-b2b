import { Children, type ReactNode } from "react";
import { useT } from "../../i18n/react";
import { Modal, useDialogOpener } from "../quote/Modal";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog";
import { Button } from "./button";
import { DialogFooter } from "./dialog";

type ConfirmationProps = {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
};

export function ConfirmDialog({
  title,
  description,
  children,
  confirmLabel,
  cancelLabel,
  busy = false,
  danger = false,
  onConfirm,
  onClose,
}: ConfirmationProps & {
  description?: string;
  cancelLabel?: string;
  danger?: boolean;
}) {
  const { t } = useT();
  const focus = useDialogOpener();
  const message = description ?? children;
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent
        {...focus}
        className="max-h-(--taille-92dvh) min-w-0 grid-cols-1 overflow-y-auto overscroll-contain border-0 text-sm wrap-anywhere max-sm:p-4"
      >
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle className="m-0">{title}</AlertDialogTitle>
          {Children.count(message) > 0 && (
            <AlertDialogDescription asChild>
              <div className="grid min-w-0 gap-2 [&>p]:m-0">{message}</div>
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        {description != null && children}
        <AlertDialogFooter className="min-w-0 sm:flex-wrap">
          <AlertDialogCancel
            variant="ghost"
            className="max-w-full bg-transparent shadow-none pointer-coarse:min-h-touch"
          >
            {cancelLabel ?? t("Annuler")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={danger ? "destructive" : "default"}
            className="max-w-full shadow-none pointer-coarse:min-h-touch"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ConfirmFormDialog({
  title,
  children,
  confirmLabel,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmationProps) {
  const { t } = useT();
  return (
    <Modal title={title} onClose={onClose} className="confirm-dialog">
      <div className="confirm-dialog-body">{children}</div>
      <DialogFooter className="sticky -bottom-4 bg-background py-4 sm:-bottom-6">
        <Button type="button" variant="ghost" onClick={onClose}>
          {t("Annuler")}
        </Button>
        <Button type="button" disabled={busy} aria-busy={busy || undefined} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </Modal>
  );
}
