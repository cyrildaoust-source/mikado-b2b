import { useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { journalDate, type JournalEntry } from "../../domain/project-journal";
import { useT } from "../../i18n/react";
import { deferredDialog } from "../ui/LazyDialogs";
import { Button } from "../ui/button";
import { useToast } from "../ui/Toast";

const RecordStep = deferredDialog(() => import("./JournalDialogs").then((m) => m.RecordStep));
const ViewStep = deferredDialog(() => import("./JournalDialogs").then((m) => m.ViewStep));

export function ProjectJournal({
  quoteId, entries, count, archived, preparing, save, onContinue,
}: {
  quoteId: number;
  entries: JournalEntry[];
  count: number;
  archived: boolean;
  preparing: boolean;
  save: (body: FormData) => Promise<void>;
  onContinue?: () => void;
}) {
  const { t } = useT();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [opened, setOpened] = useState<JournalEntry | null>(null);
  return (
    <section className="mx-auto grid w-full min-w-0 max-w-5xl gap-6 wrap-anywhere" aria-label={t("Journal du projet")}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="grid min-w-0 gap-1">
          <h2 className="text-xl font-medium">{t("Journal du projet")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Chaque étape conserve une copie datée des planches du projet.")}
          </p>
        </div>
        {!archived && (
          <Button type="button" className="min-h-11 max-w-full" disabled={!count || preparing} onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />{t("Enregistrer une étape")}
          </Button>
        )}
      </div>
      <div className="min-w-0">
        <h3 className="mb-3 text-base font-medium">{t("Tableau des révisions")}</h3>
        {entries.length ? (
          <div className="divide-y border-y text-sm">
            <div className="journal-row hidden bg-muted/50 font-medium" aria-hidden="true">
              <span>{t("Étape")}</span><span>{t("Date")}</span>
              <span>{t("Modifications")}</span><span className="text-right">{t("Planches")}</span>
            </div>
            <ol className="m-0 list-none divide-y p-0">
              {entries.map((entry) => (
                <li className="journal-row grid" key={entry.id}>
                  <div className="flex min-w-0 items-baseline gap-3 font-medium">
                    <span className="text-muted-foreground tabular-nums">{String(entry.number).padStart(2, "0")}</span>
                    <span>{entry.title}</span>
                  </div>
                  <time className="text-muted-foreground tabular-nums" dateTime={entry.createdAt}>
                    {journalDate(entry.createdAt)}
                  </time>
                  <span>{entry.changes || "—"}</span>
                  <Button type="button" variant="outline" className="min-h-11 max-w-full justify-self-start md:justify-self-end"
                    onClick={() => setOpened(entry)}>
                    {entry.pages.length === 1 ? t("1 planche") : t("{n} planches", { n: entry.pages.length })}
                    <span className="sr-only">{t("Voir les planches de l’étape {n}", { n: entry.number })}</span>
                    <ArrowRight aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <p className="border-y py-6 text-sm text-muted-foreground">
            {t("Aucune étape enregistrée. Commencez par le moodboard, une esquisse ou un premier rendu.")}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <h3 className="text-base font-medium">{t("Projet en cours")}</h3>
          <span className="text-sm text-muted-foreground" role="status">
            {preparing ? t("Préparation…") : count === 1 ? t("1 planche") : t("{n} planches", { n: count })}
          </span>
        </div>
        {onContinue && (
          <Button type="button" variant="secondary" className="min-h-11 max-w-full" onClick={onContinue}>
            {t("Ouvrir les planches actuelles")}<ArrowRight aria-hidden="true" />
          </Button>
        )}
      </div>
      {creating && (
        <RecordStep entries={entries} count={count} onClose={() => setCreating(false)}
          onRecord={async (body) => {
            await save(body);
            setCreating(false);
            toast(t("Étape enregistrée dans le journal."));
          }} />
      )}
      {opened && <ViewStep entry={opened} quoteId={quoteId} onClose={() => setOpened(null)} />}
    </section>
  );
}
