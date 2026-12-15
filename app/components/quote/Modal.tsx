import { useRef, type ReactNode } from "react";
import { XIcon } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { useT } from "~/i18n/react";

/** Titre : un numéro (« AAI-2026-0102 ») ne se coupe jamais à son trait d'union. */
function Titre({ text }: { text: string }) {
  const parts = text.split(/(\S*\d\S*)/);
  return (
    <>
      {parts.map((p, i) =>
        /\d/.test(p) ? (
          <span key={i} className="whitespace-nowrap">
            {p}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

const PREMIER_CHAMP =
  'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not(:disabled), textarea:not(:disabled)';

/**
 * Fenêtre de l'outil : le Dialog shadcn. Elle s'ouvre au montage et se ferme
 * par la croix (icône de 32 px, « Fermer » pour les lecteurs d'écran), Échap,
 * un clic sur le voile ou « Annuler » en bas : le parent la retire alors
 * (onClose). Sous 640 px, c'est une feuille collée en bas de l'écran, actions
 * (.modal-actions) en pleine largeur (relecture du 14/12/2026, défauts 48 et 50).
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
  const { t } = useT();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          "max-h-[calc(100svh-2rem)] overflow-y-auto overscroll-contain",
          // Téléphone : feuille en bas d'écran.
          "max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-h-[90svh] max-sm:max-w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-xl max-sm:border-x-0 max-sm:border-b-0 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=closed]:zoom-out-100",
          "max-sm:[&_.modal-actions]:flex-col-reverse max-sm:[&_.modal-actions]:items-stretch max-sm:[&_.modal-actions_button]:w-full",
          wide && "sm:max-w-5xl",
          className,
        )}
        aria-describedby={undefined}
        showCloseButton={false}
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
        <DialogHeader className="flex-row items-start justify-between gap-3 text-left">
          <DialogTitle className="leading-snug">
            <Titre text={title} />
          </DialogTitle>
          <DialogClose asChild>
            <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-2 shrink-0 text-muted-foreground" aria-label={t("Fermer")}>
              <XIcon aria-hidden="true" />
            </Button>
          </DialogClose>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
