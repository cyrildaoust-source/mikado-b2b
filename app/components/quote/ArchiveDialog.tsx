import { useState } from "react";
import { useT } from "../../i18n/react";
import { LOSS_NOTE_MAX, LOSS_REASONS } from "../../domain/loss";
import { Modal } from "./Modal";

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
      <p>{t("Vous pourrez le retrouver et le restaurer depuis les archives.")}</p>
      {askReason && (
        <fieldset className="loss-reasons">
          <legend>{t("Le projet s'arrête ? Dites-nous pourquoi")}</legend>
          <p className="muted">
            {t("Facultatif. Mikado Deco compte ces raisons pour améliorer l'outil et le catalogue.")}
          </p>
          <label className="check">
            <input
              type="radio"
              name="lossReason"
              value=""
              checked={reason === ""}
              onChange={() => setReason("")}
            />
            {t("Simple rangement, le devis n'est pas perdu")}
          </label>
          {LOSS_REASONS.map((r) => (
            <label className="check" key={r.key}>
              <input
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
              <textarea
                rows={2}
                maxLength={LOSS_NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("Par exemple : chaises trouvées 8 % moins cher sur un site allemand")}
              />
            </label>
          )}
        </fieldset>
      )}
      <footer className="modal-actions">
        <button onClick={onClose}>{t("Annuler")}</button>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            onArchive(reason ? { lossReason: reason, lossNote: note } : {})
          }
        >
          {reason ? t("Archiver comme perdu") : t("Archiver")}
        </button>
      </footer>
    </Modal>
  );
}
