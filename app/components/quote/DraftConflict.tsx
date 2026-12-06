import { useState } from "react";
import { draftDiff, type DraftEntry } from "../../domain/draft-store";
import type { QuoteState } from "../../domain/quote";

const time = (iso: string | number) =>
  new Date(iso).toLocaleString("fr-BE", { timeZone: "Europe/Brussels", dateStyle: "short", timeStyle: "short" });

/** Constat 59 : dernier enregistrement confirmé par le serveur, pas la saisie locale. */
export function SyncLine({ at, pending, failed }: { at: string | null; pending: boolean; failed: boolean }) {
  if (!at) return null;
  return (
    <small className={`sync-line${failed ? " is-failed" : ""}`} role={failed ? "alert" : undefined}>
      {failed
        ? `Pas enregistré : dernière version enregistrée le ${time(at)}`
        : pending
          ? `Dernier enregistrement : ${time(at)}`
          : `Enregistré le ${time(at)}`}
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
  const [open, setOpen] = useState(false);
  const diff = draftDiff(entry.state, saved);
  return (
    <div className="notice draft-conflict" role="alert">
      <p>
        Une saisie non enregistrée du {time(entry.savedAt)} est restée sur cet
        appareil, mais le devis a été modifié depuis ailleurs. Elle n'a pas été
        appliquée.
      </p>
      <div className="draft-conflict-actions">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Masquer les différences" : `Voir les différences (${diff.length})`}
        </button>
        <button type="button" disabled={busy} onClick={onCopy}>
          Récupérer dans un nouveau devis
        </button>
        <button type="button" className="text-button" onClick={onIgnore}>
          Écarter cette saisie
        </button>
      </div>
      {open && (
        <ul className="draft-diff">
          {diff.length ? diff.map((d) => <li key={d}>{d}</li>) : <li>Aucune différence de contenu.</li>}
        </ul>
      )}
    </div>
  );
}
