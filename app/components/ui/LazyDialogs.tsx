import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { useT } from "../../i18n/react";
import { Button } from "./button";

const useClientLayout = typeof document === "undefined" ? useEffect : useLayoutEffect;

type DialogProps = {
  onClose: () => void;
  title?: ReactNode;
  fallback?: ReactNode;
};

function PendingDialog({ failed, onClose, title, fallback }: DialogProps & { failed: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const { t } = useT();
  const [waiting, setWaiting] = useState(false);
  useClientLayout(() => {
    const dialog = box.current;

    if (!dialog) return;
    // Bloquer aussitôt la page et garder Échap, même sur une connexion lente.
    dialog.showModal();
    const timer = setTimeout(() => setWaiting(true), 150);

    return () => {
      clearTimeout(timer);
      dialog.close();
    };
  }, []);
  const message = failed ? t("Une erreur est survenue") : t("Chargement…");
  const content = failed ? fallback : null;

  return (
    <dialog
      ref={box}
      aria-label={content ? undefined : message}
      aria-labelledby={content ? heading : undefined}
      onCancel={onClose}
      data-loading={failed ? undefined : waiting ? "visible" : "pending"}
    >
      {!failed ? (
        <>
          <span role="status">{message}</span>
          <Button type="button" variant="secondary" onClick={onClose}>{t("Annuler")}</Button>
        </>
      ) : content ? (
        <>
          <span id={heading} hidden>{title}</span>
          {content}
        </>
      ) : (
        <>
          <p role="alert">{message}</p>
          <div className="modal-actions">
            <Button type="button" variant="secondary" onClick={onClose}>{t("Annuler")}</Button>
          </div>
        </>
      )}
    </dialog>
  );
}

// Le bouton reste en place pendant le chargement. Un autre geste annule
// l'ouverture pour ne pas déplacer le focus après une réponse tardive.
function WaitOnTrigger({ onClose, onWaiting }: {
  onClose: () => void;
  onWaiting: (waiting: boolean) => void;
}) {
  const { t } = useT();
  useClientLayout(() => {
    const timer = setTimeout(() => onWaiting(true), 250);
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();
      if (event.key === "Escape" || event.key === "Tab") onClose();
    };
    document.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", onClose, true);
    return () => {
      clearTimeout(timer);
      onWaiting(false);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", onClose, true);
    };
  }, [onClose, onWaiting]);
  return <span className="sr-only" role="status">{t("Chargement…")}</span>;
}

// Réservé aux fenêtres montées à la demande. Les alertes qui protègent
// les modifications hors ligne restent importées avec leur éditeur.
export function deferredDialog<P extends DialogProps>(
  load: () => Promise<ComponentType<P>>,
) {
  let loaded: ComponentType<P> | undefined;
  let loading: Promise<ComponentType<P>> | undefined;
  function prepare() {
    return loading ??= load().then((component) => (loaded = component)).finally(() => { loading = undefined; });
  }
  function DeferredDialog(props: P & { onWaiting?: (waiting: boolean) => void }) {
    const [View, setView] = useState(() => loaded);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (View) return;

      if (!navigator.onLine) {
        setFailed(true);

        return;
      }

      let active = true;
      void prepare().then(
        (component) => {
          if (active) setView(() => component);
        },
        () => { if (active) setFailed(true); },
      );

      return () => { active = false; };
    }, [View]);

    if (View) return <View {...props} />;
    if (props.onWaiting && !failed) return <WaitOnTrigger onClose={props.onClose} onWaiting={props.onWaiting} />;

    return <PendingDialog failed={failed} onClose={props.onClose} title={props.title} fallback={props.fallback} />;
  }
  DeferredDialog.preload = () => {
    if (!loaded && navigator.onLine) void prepare().catch(() => undefined);
  };
  return DeferredDialog;
}

type ModalProps = ComponentProps<typeof import("../quote/Modal").Modal>;

export const Modal = deferredDialog<ModalProps & { fallback?: ReactNode }>(() => import("../quote/Modal").then((m) => m.Modal));
export const ConfirmDialog = deferredDialog(() => import("./ConfirmDialog").then((m) => m.ConfirmDialog));
export const ConfirmFormDialog = deferredDialog(() => import("./ConfirmDialog").then((m) => m.ConfirmFormDialog));
export const RequestDialog = deferredDialog(() => import("../requests/RequestDialog").then((m) => m.RequestDialog));
export const PhotoViewer = deferredDialog(() => import("../catalog/PhotoViewer").then((m) => m.PhotoViewer));
