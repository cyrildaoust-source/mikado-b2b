import { useEffect, useRef, type ReactNode } from "react";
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
      // Le premier ajout remplace les actions du devis vide par celles de chaque section.
      if (target?.id && !target.isConnected) {
        const replacement = document.getElementById(target.id);
        if (replacement) {
          event.preventDefault();
          replacement.focus();
        }
        return;
      }
      if (!target?.isConnected) return;
      event.preventDefault();
      const summary = target.closest("details:not([open])")?.querySelector("summary");
      (summary ?? target).focus({ preventScroll: true });
    },
  };
}

// Les actions empilées et les libellés sur plusieurs lignes demandent un
// peu plus de place sur téléphone. Le contenu ne change jamais ce gabarit.
export const dialogHeights = {
  sm: "h-(--taille-360)",
  md: "h-(--taille-480) max-sm:h-(--taille-560)",
  lg: "h-(--taille-600) max-sm:h-(--taille-640)",
  xl: "h-(--taille-760)",
};

export function Modal({
  title,
  children,
  onClose,
  wide = false,
  stable,
  footer,
  className,
}: {
  title: ReactNode;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  stable?: keyof typeof dialogHeights;
  footer?: ReactNode;
  className?: string;
}) {
  const focus = useDialogOpener();
  useEffect(() => {
    if (!CSS.supports("selector(select:open)")) return;
    // Laisser le navigateur fermer la liste avant que Radix ne ferme toute la fiche.
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.target instanceof Element && event.target.closest("select:open"))
        event.stopPropagation();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, []);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          "max-h-(--taille-92dvh) min-w-0 grid-cols-1 overflow-y-auto overscroll-contain border-0 text-sm max-sm:p-4",
          wide && "sm:max-w-5xl",
          stable && dialogHeights[stable],
          stable && "w-[calc(100%-var(--espace-32))] data-[state=open]:animate-none data-[state=closed]:animate-none",
          stable && (footer
            ? "grid-rows-[auto_minmax(var(--taille-96),1fr)_auto]"
            : "grid-rows-[auto_minmax(var(--taille-96),1fr)]"),
          className,
        )}
        aria-describedby={undefined}
        onEscapeKeyDown={(event) => {
          // La liste peut déjà avoir le focus avant que Radix active sa propre couche.
          if (event.target instanceof Element && event.target.closest('[role="listbox"]')) event.preventDefault();
        }}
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
          const viewport = field?.closest(".modal-scroll")?.getBoundingClientRect();
          const input = field?.getBoundingClientRect();
          const clipped = viewport && input && (input.top < viewport.top || input.bottom > viewport.bottom);
          const first = clipped
            ? box.querySelector<HTMLElement>('select:not(:disabled,[aria-hidden="true"]), [data-slot="select-trigger"]:not(:disabled)')
            : field;
          (first ?? box).focus({ preventScroll: true });
        }}
        onCloseAutoFocus={focus.onCloseAutoFocus}
      >
        <DialogHeader className="min-w-0 pr-6 text-left">
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
        </DialogHeader>
        {stable ? <div className="modal-scroll">{children}</div> : children}
        {footer}
      </DialogContent>
    </Dialog>
  );
}
