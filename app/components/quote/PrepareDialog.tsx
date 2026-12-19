import { useState, type ComponentProps } from "react";
import { missingEssentials, needsDeliveryAddress } from "../../domain/quote";
import { defaultPdfPriceMode, type PdfPriceMode } from "../../domain/quote-prices";
import { formatList } from "../../i18n/core";
import { LIBELLES } from "../../i18n/libelles";
import { useT } from "../../i18n/react";
import { QuoteDocument } from "../QuoteDocument";
import { Button } from "../ui/button";
import { Modal } from "./Modal";
import { PdfPriceChoice } from "./PdfPriceChoice";

export function PrepareDialog({
  document,
  initialMode,
  forShare,
  previousLink,
  refreshNotice,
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
  initialMode?: PdfPriceMode;
  forShare: boolean;
  previousLink?: number;
  refreshNotice?: string;
  translatedError?: string;
  busy: boolean;
  locked: boolean;
  complete: boolean;
  step: string;
  onPrepare: (pdfPriceMode?: PdfPriceMode) => void;
  onComplete: () => void;
  onEditClient: () => void;
  onClose: () => void;
}) {
  const { t, tx } = useT();
  const { state, version } = document;
  const [mode, setMode] = useState(() => initialMode ?? defaultPdfPriceMode(state));
  const canChoose = state.schemaVersion === 2 && !state.vatFranchise;
  const client = state.client.trim();
  const missing = missingEssentials(state);

  return (
    <Modal
      title={forShare
        ? t("Préparer le partage")
        : refreshNotice
          ? t("Figer la R{n} ?", { n: version })
          : t("Figer la R{n}", { n: version })}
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
              onClick={() => onPrepare(canChoose ? mode : undefined)}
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
        {refreshNotice ?? (forShare
          ? t("Figez la R{n} avant de choisir comment la partager. Rien n’est envoyé à cette étape.", { n: version })
          : t("Vérifiez le client, les produits et les conditions. La R{n} ne changera plus ; le brouillon reste modifiable.", { n: version }))}
      </p>
      {previousLink !== undefined && (
        <p className="notice">
          {t("Si vous figez cette version, le lien de la R{n} cessera de fonctionner.", { n: previousLink })}
        </p>
      )}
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
      {client && canChoose && (
        <PdfPriceChoice mode={mode} onChange={setMode} disabled={busy || locked} />
      )}
      <div className="preview-scroll" role="region" aria-label={t("Aperçu client")} tabIndex={0}>
        <QuoteDocument {...document} state={canChoose ? { ...state, pdfPriceMode: mode } : state} />
      </div>
    </Modal>
  );
}
