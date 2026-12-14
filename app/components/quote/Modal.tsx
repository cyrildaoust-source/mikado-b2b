import { useRef, type ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { cn } from "~/lib/utils";

const PREMIER_CHAMP =
  'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not(:disabled), textarea:not(:disabled)';

/**
 * Fenêtre de l'outil : le Dialog shadcn tel quel. Elle s'ouvre au montage et
 * se ferme par la croix, Échap ou un clic sur le voile : le parent la retire
 * alors (onClose).
 */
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
  /** Classe en plus sur la fenêtre, pour une mise en page propre. */
  className?: string;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          "max-h-[calc(100svh-2rem)] overflow-y-auto overscroll-contain",
          wide && "sm:max-w-5xl",
          className,
        )}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // Le focus va au premier champ à remplir, pas à la croix. Sur écran
          // tactile on le laisse : le clavier masquerait la fenêtre.
          event.preventDefault();
          if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
          const dialog = event.currentTarget as HTMLElement;
          const champ = matchMedia("(pointer: fine)").matches
            ? dialog.querySelector<HTMLElement>(PREMIER_CHAMP)
            : null;
          (champ ?? dialog).focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          // Le focus revient à l'élément qui a ouvert la fenêtre ; rangé dans
          // un menu refermé (« Autres actions »), au bouton du menu.
          event.preventDefault();
          const ouvreur = opener.current;
          if (!ouvreur?.isConnected) return;
          const menu = ouvreur.closest("details:not([open])");
          (menu?.querySelector<HTMLElement>("summary") ?? ouvreur).focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
