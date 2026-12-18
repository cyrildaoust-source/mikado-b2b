import { Children, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { useT } from "../../i18n/react";
import { Modal, dialogHeights, useDialogOpener } from "../quote/Modal";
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
  stable?: keyof typeof dialogHeights;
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
  stable,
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
        className={cn(
          "max-h-(--taille-92dvh) min-w-0 grid-cols-1 overflow-y-auto overscroll-contain border-0 text-sm wrap-anywhere max-sm:p-4",
          stable && dialogHeights[stable],
          stable && "grid-rows-[auto_minmax(var(--taille-96),1fr)_auto] data-[state=open]:animate-none data-[state=closed]:animate-none",
        )}
      >
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle className="m-0">{title}</AlertDialogTitle>
          {Children.count(message) > 0 && (
            <AlertDialogDescription asChild>
              <div className="grid min-w-0 gap-2 [&>p]:m-0">{message}</div>
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        {description != null && (stable ? <div className="modal-scroll">{children}</div> : children)}
        <AlertDialogFooter className="min-w-0 sm:flex-wrap">
          <AlertDialogCancel
            variant="ghost"
            className="max-w-full bg-transparent shadow-none pointer-coarse:min-h-touch"
          >
            {cancelLabel ?? t("Annuler")}
          </AlertDialogCancel>
          <AlertDialogAction
            variant={danger ? "destructive" : "default"}
            className="relative max-w-full px-6 shadow-none aria-busy:before:absolute aria-busy:before:left-2 aria-busy:before:mr-0 pointer-coarse:min-h-touch"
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
  stable = "md",
  title,
  children,
  confirmLabel,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmationProps) {
  const { t } = useT();
  return (
    <Modal title={title} onClose={onClose} className="confirm-dialog" stable={stable} footer={
      <DialogFooter className="border-t pt-3">
        <Button type="button" variant="ghost" onClick={onClose}>
          {t("Annuler")}
        </Button>
        <Button type="button" disabled={busy} aria-busy={busy || undefined} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    }>
      <div className="confirm-dialog-body">{children}</div>
    </Modal>
  );
}
