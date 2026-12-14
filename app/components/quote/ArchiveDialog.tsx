import { useState } from "react";
import { useT } from "../../i18n/react";
import { LOSS_NOTE_MAX, LOSS_REASONS } from "../../domain/loss";
import { Modal } from "./Modal";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { Button } from "~/components/ui/button";

/**
 * Archiver un devis (14/12/2026) : pour un devis qui n'a pas abouti,
 * l'architecte dit pourquoi. « Simple rangement » n'enregistre aucun motif.
 * Un devis accepté ou commandé s'archive sans cette question.
 */
export function ArchiveDialog({
  askReason,
  busy,
  onClose,
  onArchive,
}: {
  askReason: boolean;
  busy: boolean;
  onClose: () => void;
  onArchive: (extra: Record<string, string>) => void;
}) {
  const { t } = useT();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  return (
    <Modal title={t("Archiver ce devis ?")} onClose={onClose}>
      <p>{t("Restaurable depuis les archives.")}</p>
      {askReason && (
        <fieldset className="loss-reasons">
          <legend>{t("Pourquoi le projet s'arrête ?")}</legend>
          <p className="muted">
            {t("Facultatif.")}
          </p>
          <label className="check">
            <Input
              type="radio"
              name="lossReason"
              value=""
              checked={reason === ""}
              onChange={() => setReason("")}
            />
            {t("Rangement seulement")}
          </label>
          {LOSS_REASONS.map((r) => (
            <label className="check" key={r.key}>
              <Input
                type="radio"
                name="lossReason"
                value={r.key}
                checked={reason === r.key}
                onChange={() => setReason(r.key)}
              />
              {t(r.label)}
            </label>
          ))}
          {reason && (
            <label className="loss-note">
              {t("Précision (facultatif)")}
              <Textarea
                rows={2}
                maxLength={LOSS_NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("Ex. chaises 8 % moins cher ailleurs")}
              />
            </label>
          )}
        </fieldset>
      )}
      <footer className="modal-actions">
        <Button onClick={onClose}>{t("Annuler")}</Button>
        <Button
          variant="primary"
          disabled={busy}
          onClick={() =>
            onArchive(reason ? { lossReason: reason, lossNote: note } : {})
          }
        >
          {reason ? t("Archiver comme perdu") : t("Archiver")}
        </Button>
      </footer>
    </Modal>
  );
}
