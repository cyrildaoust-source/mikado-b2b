import { useState } from "react";
import { useT } from "../../i18n/react";
import { LOSS_NOTE_MAX, LOSS_REASONS } from "../../domain/loss";
import { ConfirmDialog } from "../ui/ConfirmDialog";

/**
 * Archiver un devis : un seul geste de rangement (constat 23, 15/12/2026),
 * avec un motif facultatif. Seul « perdu » compte dans les devis perdus et
 * demande pourquoi (14/12/2026) ; un devis accepté ou commandé ne se perd pas.
 */
export function ArchiveDialog({
  askReason,
  liveLink,
  clientName,
  busy,
  onClose,
  onArchive,
}: {
  askReason: boolean;
  /** Un lien client est ouvert : l'archivage le ferme. */
  liveLink: boolean;
  clientName: string;
  busy: boolean;
  onClose: () => void;
  onArchive: (extra: Record<string, string>) => void;
}) {
  const { t } = useT();
  const [motive, setMotive] = useState<"done" | "lost" | "mistake">("done");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const motives: ["done" | "lost" | "mistake", string][] = [
    ["done", t("Projet terminé ou rangé")],
    ...(askReason ? [["lost", t("Projet perdu")] as ["lost", string]] : []),
    ["mistake", t("Créé par erreur")],
  ];
  return (
    <ConfirmDialog
      title={t("Archiver ce devis ?")}
      confirmLabel={t("Archiver")}
      busy={busy}
      onClose={onClose}
      onConfirm={() =>
        onArchive(
          motive === "lost" && reason
            ? { motive, lossReason: reason, lossNote: note }
            : { motive },
        )
      }
    >
      <p>
        {liveLink
          ? t("Le lien client se ferme : {client} ne pourra plus ouvrir la proposition. Le devis reste dans « Archivés ».", { client: clientName })
          : t("Le devis reste dans « Archivés », en lecture seule.")}
      </p>
      <fieldset className="loss-reasons">
        <legend>{t("Motif (facultatif)")}</legend>
        {motives.map(([key, label]) => (
          <label className="check" key={key}>
            <input
              type="radio"
              name="motive"
              value={key}
              checked={motive === key}
              onChange={() => setMotive(key)}
            />
            {label}
          </label>
        ))}
        {motive === "lost" && (
          <select
            aria-label={t("Pourquoi le projet s'arrête ?")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          >
            <option value="">{t("Pourquoi ? (facultatif)")}</option>
            {LOSS_REASONS.map((r) => (
              <option key={r.key} value={r.key}>
                {t(r.label)}
              </option>
            ))}
          </select>
        )}
        {motive === "lost" && reason && (
          <label className="loss-note">
            {t("Précision (facultatif)")}
            <textarea
              rows={2}
              maxLength={LOSS_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("Ex. chaises 8 % moins cher ailleurs")}
            />
          </label>
        )}
      </fieldset>
    </ConfirmDialog>
  );
}
