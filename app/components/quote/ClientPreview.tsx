import type { ComponentProps } from "react";
import { useT } from "../../i18n/react";
import { LIBELLES } from "../../i18n/libelles";
import { QuoteDocument } from "../QuoteDocument";
import { Button } from "../ui/button";
import { Modal } from "./Modal";

export type ClientDocument = ComponentProps<typeof QuoteDocument>;

/** Le rendu commercial applique la langue, les remises et les prix du client.
 * La consultation n'ouvre aucun lien public et ne marque pas le devis envoyé. */
export function ClientPreview({ document, onShare, onClose }: {
  document: ClientDocument;
  onShare?: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <Modal
      title={t("Aperçu client")}
      wide
      className="document-preview-dialog"
      stable="xl"
      onClose={onClose}
      footer={(
        <footer className="modal-actions revision-actions">
          <Button type="button" variant="secondary" onClick={onClose}>{t(LIBELLES.fermer)}</Button>
          {onShare && <Button type="button" onClick={onShare}>{t("Préparer le partage")}</Button>}
        </footer>
      )}
    >
      <p className="muted">{t("Cet aperçu n’envoie rien au client.")}</p>
      <div className="preview-scroll" role="region" aria-label={t("Aperçu client")} tabIndex={0}>
        <QuoteDocument {...document} />
      </div>
    </Modal>
  );
}
