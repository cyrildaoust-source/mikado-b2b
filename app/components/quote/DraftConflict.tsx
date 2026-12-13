import { screenIntl } from "../../i18n/core";
import { useState } from "react";
import { draftDiff, type DraftEntry } from "../../domain/draft-store";
import type { QuoteState } from "../../domain/quote";
import { useT } from "../../i18n/react";

const time = (iso: string | number) =>
  new Date(iso).toLocaleString(screenIntl(), { timeZone: "Europe/Brussels", dateStyle: "short", timeStyle: "short" });

/** Constat 59 : dernier enregistrement confirmé par le serveur, pas la saisie locale. */
export function SyncLine({ at, pending, failed }: { at: string | null; pending: boolean; failed: boolean }) {
  const { t } = useT();
  if (!at) return null;
  return (
    <small className={`sync-line${failed ? " is-failed" : ""}`} role={failed ? "alert" : undefined}>
      {failed
        ? t("Pas enregistré : dernière version enregistrée le {v1}", { v1: time(at) })
        : pending
          ? t("Dernier enregistrement : {v1}", { v1: time(at) })
          : t("Enregistré le {v1}", { v1: time(at) })}
    </small>
  );
}

/**
 * Saisie gardée sur cet appareil, partie d'une version que le devis a
 * dépassée (autre onglet, autre appareil, collègue). Elle n'écrase rien :
 * on compare, puis on la récupère dans un nouveau devis ou on l'écarte.
 */
export function DraftConflict({
  entry,
  saved,
  busy,
  onCopy,
  onIgnore,
}: {
  entry: DraftEntry;
  saved: QuoteState;
  busy: boolean;
  onCopy: () => void;
  onIgnore: () => void;
}) {
  const { t, tx } = useT();
  const [open, setOpen] = useState(false);
  const diff = draftDiff(entry.state, saved);
  return (
    <div className="notice draft-conflict" role="alert">
      <p>
        {tx("Une saisie non enregistrée du {v1} est restée sur cet appareil, mais le devis a été modifié depuis ailleurs. Elle n'a pas été appliquée.", { v1: time(entry.savedAt) })}
      </p>
      <div className="draft-conflict-actions">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? t("Masquer les différences") : t("Voir les différences ({length})", { length: diff.length })}
        </button>
        <button type="button" disabled={busy} onClick={onCopy}>
          {t("Récupérer dans un nouveau devis")}
        </button>
        <button type="button" className="text-button" onClick={onIgnore}>
          {t("Écarter cette saisie")}
        </button>
      </div>
      {open && (
        <ul className="draft-diff">
          {diff.length ? diff.map((d) => <li key={d}>{d}</li>) : <li>{t("Aucune différence de contenu.")}</li>}
        </ul>
      )}
    </div>
  );
}
