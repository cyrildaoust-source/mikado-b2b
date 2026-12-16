import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { XIcon } from "lucide-react";
import { useT } from "../../i18n/react";
import { UNDO_MS } from "../useAutoDismiss";
import { Kbd } from "./kbd";
import { Toaster } from "./sonner";
import type { Toast } from "./Toast";

export default function ToastDisplay({ notice, reversible, dismiss }: {
  notice: Toast;
  reversible: boolean;
  dismiss: (notice: Toast, undo: boolean) => void;
}) {
  const { t } = useT();
  const last = useRef<{ notice: Toast; id: string | number } | null>(null);
  useEffect(() => {
    const keyboard = reversible && !document.querySelector(".mbe, .cn-editor");
    // Un ancien toast peut terminer sa fermeture après son remplacement
    // (changement de langue ou remontage de l'effet en mode strict).
    let active = true;
    const close = () => {
      if (active) dismiss(notice, false);
    };
    const undo = () => dismiss(notice, true);
    const id = toast(notice.message, {
      // StrictMode rejoue l'effet. Seule la même notification garde son identifiant,
      // deux gestes consécutifs pouvant avoir le même libellé.
      id: last.current?.notice === notice ? last.current.id : undefined,
      duration: reversible ? UNDO_MS : 4000,
      onAutoClose: close,
      onDismiss: close,
      style: {
        left: "max(0%, 50% - var(--mobile-offset-left))",
        translate: "-50%",
        width: "max-content",
        maxWidth: "min(var(--taille-560), var(--taille-100vw) - var(--espace-32))",
      },
      classNames: {
        content: "min-w-0",
        title: "line-clamp-2 whitespace-normal wrap-anywhere",
        cancelButton: "order-last",
      },
      cancel: {
        label: <><XIcon aria-hidden="true" className="size-4" /><span className="sr-only">{t("Fermer")}</span></>,
        onClick: close,
      },
      action: reversible ? {
        label: (
          <>
            {t("Annuler")}
            {keyboard && (
              <Kbd aria-hidden="true" className="ml-2 hidden sm:inline-flex">
                {/mac|iphone|ipad/i.test(navigator.platform) ? "⌘Z" : "Ctrl Z"}
              </Kbd>
            )}
          </>
        ),
        onClick: undo,
      } : undefined,
    });
    last.current = { notice, id };

    return () => {
      active = false;
      toast.dismiss(id);
    };
  }, [notice, reversible, dismiss, t]);

  return <Toaster position="bottom-center" />;
}
