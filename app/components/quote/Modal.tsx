import { useRef, type ReactNode } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Dialog, DialogContent } from "~/components/ui/dialog";
import { Button } from "~/components/ui/button";
import { useT } from "../../i18n/react";

const PREMIER_CHAMP =
  'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not(:disabled), textarea:not(:disabled)';

/**
 * Fenêtre de l'outil, sur le Dialog shadcn/Radix. Elle s'ouvre au montage et
 * se ferme par « Fermer », Échap ou un clic sur le voile : le parent la
 * retire alors (onClose).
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
  const { t } = useT();
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={[wide ? "wide-dialog" : "", className].filter(Boolean).join(" ")}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          // Le focus va au premier champ à remplir, pas au bouton « Fermer ».
          // Sur écran tactile on le laisse : le clavier masquerait la fenêtre.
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
        <header className="modal-head">
          <DialogPrimitive.Title asChild>
            <h2>{title}</h2>
          </DialogPrimitive.Title>
          <DialogPrimitive.Close asChild>
            <Button type="button">
              {t("Fermer")}
            </Button>
          </DialogPrimitive.Close>
        </header>
        {children}
      </DialogContent>
    </Dialog>
  );
}
