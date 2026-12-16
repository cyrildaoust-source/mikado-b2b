import { useRef, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Dialog, DialogHeader, DialogContent, DialogTitle } from "../ui/dialog";

export function useDialogOpener() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus() {
      const item = document.activeElement;
      const trigger = item?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
      opener.current = trigger
        ? document.getElementById(trigger)
        : item instanceof HTMLElement
          ? item
          : null;
    },
    onCloseAutoFocus(event: Event) {
      const target = opener.current;
      if (!target?.isConnected) return;
      event.preventDefault();
      const summary = target.closest("details:not([open])")?.querySelector("summary");
      (summary ?? target).focus({ preventScroll: true });
    },
  };
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
  className,
}: {
  title: ReactNode;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
}) {
  const focus = useDialogOpener();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          "max-h-(--taille-92dvh) min-w-0 grid-cols-1 overflow-y-auto overscroll-contain border-0 text-sm max-sm:p-4",
          wide && "sm:max-w-5xl",
          className,
        )}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          focus.onOpenAutoFocus();
          const box = event.currentTarget;
          if (!(box instanceof HTMLElement)) return;
          const field = matchMedia("(pointer: fine)").matches
            ? box.querySelector<HTMLElement>(
                'input:not([type="hidden"],[type="checkbox"],[type="radio"],:disabled,[readonly]),textarea:not(:disabled,[readonly])',
              )
            : null;
          (field ?? box).focus({ preventScroll: true });
        }}
        onCloseAutoFocus={focus.onCloseAutoFocus}
      >
        <DialogHeader className="min-w-0 pr-6 text-left">
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
