import { INTL, type Lang } from "../../i18n/core";
import { useState } from "react";
import { draftDiff, type DraftEntry } from "../../domain/draft-store";
import type { QuoteState } from "../../domain/quote";
import { useT } from "../../i18n/react";
import { Button } from "~/components/ui/button";

const time = (lang: Lang, iso: string | number) =>
  new Date(iso).toLocaleString(INTL[lang], { timeZone: "Europe/Brussels", dateStyle: "short", timeStyle: "short" });

export function SyncLine({ confirmedAt, pending, failed }: { confirmedAt: string | null; pending: boolean; failed: boolean }) {
  const { t, lang } = useT();
  if (!confirmedAt) return null;
  return (
    <small className={`sync-line${failed ? " is-failed" : ""}`} role={failed ? "alert" : undefined}>
      {failed
        ? t("Non enregistré. Dernier enregistrement : {v1}", { v1: time(lang, confirmedAt) })
        : pending
          ? t("Dernier enregistrement : {v1}", { v1: time(lang, confirmedAt) })
          : t("Enregistré le {v1}", { v1: time(lang, confirmedAt) })}
    </small>
  );
}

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
  const { t, tx, lang } = useT();
  const [open, setOpen] = useState(false);
  const diff = draftDiff(entry.state, saved, lang);
  return (
    <div className="notice" role="alert">
      <p>
        {tx("Saisie non enregistrée du {v1} ignorée : le devis a changé ailleurs.", { v1: time(lang, entry.savedAt) })}
      </p>
      <div className="draft-conflict-actions">
        <Button variant="secondary" type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? t("Masquer les différences") : t("Voir les différences ({length})", { length: diff.length })}
        </Button>
        <Button variant="secondary" type="button" disabled={busy} onClick={onCopy}>
          {t("Récupérer dans un nouveau devis")}
        </Button>
        <Button variant="link" type="button" onClick={onIgnore}>
          {t("Écarter cette saisie")}
        </Button>
      </div>
      {open && (
        <ul className="draft-diff">
          {diff.length ? diff.map((d) => <li key={d}>{d}</li>) : <li>{t("Aucune différence de contenu.")}</li>}
        </ul>
      )}
    </div>
  );
}
