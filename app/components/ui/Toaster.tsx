/**
 * Toasts (sonner), habillés par app/styles/ui.css (`unstyled` + classes ui-*).
 * Monté une fois dans app/routes/app.tsx. Ailleurs :
 *   import { toast } from "~/components/ui/Toaster";
 *   toast("Lien copié");  toast.error("Envoi refusé");
 *   toast("Accès retiré", { action: { label: "Annuler", onClick } });
 */
import { Toaster as Sonner, toast } from "sonner";

export { toast };

export function Toaster() {
  return (
    <Sonner
      position="bottom-center"
      visibleToasts={3}
      gap={8}
      // Lu par le lecteur d'écran : la région porte un nom.
      containerAriaLabel="Notifications"
      toastOptions={{
        unstyled: true,
        duration: 5000,
        classNames: {
          toast: "ui-toast",
          title: "ui-toast-title",
          description: "ui-toast-desc",
          actionButton: "ui-toast-action",
          cancelButton: "ui-toast-cancel",
          error: "ui-toast-error",
          success: "ui-toast-success",
        },
      }}
    />
  );
}
