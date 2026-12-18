import type { ComponentProps } from "react";
import { missingEssentials, needsDeliveryAddress } from "../../domain/quote";
import { formatList } from "../../i18n/core";
import { LIBELLES } from "../../i18n/libelles";
import { useT } from "../../i18n/react";
import { QuoteDocument } from "../QuoteDocument";
import { Button } from "../ui/button";
import { Modal } from "./Modal";

export function PrepareDialog({
  document,
  translatedError,
  busy,
  locked,
  complete,
  step,
  onPrepare,
  onComplete,
  onEditClient,
  onClose,
}: {
  document: ComponentProps<typeof QuoteDocument>;
  translatedError?: string;
  busy: boolean;
  locked: boolean;
  complete: boolean;
  step: string;
  onPrepare: () => void;
  onComplete: () => void;
  onEditClient: () => void;
  onClose: () => void;
}) {
  const { t, tx } = useT();
  const { state, version } = document;
  const client = state.client.trim();
  const missing = missingEssentials(state);

  return (
    <Modal
      title={t("Figer la R{n}", { n: version })}
      wide
      className="document-preview-dialog"
      stable="xl"
      onClose={onClose}
      footer={(
        <footer className="modal-actions revision-actions">
          <Button variant="secondary" onClick={onClose}>{t(LIBELLES.fermer)}</Button>
          {client ? (
            <Button
              disabled={busy || locked || !complete}
              aria-busy={busy || undefined}
              onClick={onPrepare}
            >
              {busy ? step : t("Figer la R{n}", { n: version })}
            </Button>
          ) : (
            <Button disabled={busy || locked} onClick={onEditClient}>
              {t("Ajouter le client")}
            </Button>
          )}
        </footer>
      )}
    >
      <p>
        {t("Vérifiez le client, les produits et les conditions. La R{n} ne changera plus ; le brouillon reste modifiable.", { n: version })}
      </p>
      {translatedError && <p role="alert" className="error">{translatedError}</p>}
      {!client && (
        <p className="notice">
          {t("Ajoutez le nom du client pour voir l’aperçu.")}
        </p>
      )}
      {client && needsDeliveryAddress(state) && (
        <p className="muted">
          {t("Adresse de livraison : à donner par le client en acceptant, ou par vous en commandant.")}
        </p>
      )}
      {client && missing.length > 0 && (
        <p className="notice">
          {tx("Il manque {v1} : accord de principe seulement.", { v1: formatList("fr", missing) })}{" "}
          <Button variant="link" type="button" onClick={onComplete}>
            {t("Compléter d'abord")}
          </Button>
        </p>
      )}
      <div className="preview-scroll">
        <QuoteDocument {...document} />
      </div>
    </Modal>
  );
}
