import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowRight, CircleDashed, Plus, X } from "lucide-react";
import { journalDate, type JournalEntry } from "../../domain/project-journal";
import { useT } from "../../i18n/react";
import { KeyedError } from "../../lib/keyed-error";
import { shownError, type Shown } from "../../lib/browser-error";
import { Breadcrumb } from "../Breadcrumb";
import { ConfirmDialog, deferredDialog } from "../ui/LazyDialogs";
import { Button } from "../ui/button";
import { useToast } from "../ui/Toast";

const RecordStep = deferredDialog(() => import("./JournalDialogs").then((m) => m.RecordStep));
const ViewStep = deferredDialog(() => import("./JournalDialogs").then((m) => m.ViewStep));
type Plan = { id: string; title: string };
type Props = {
  id: number;
  number: string;
  project: string;
  archived: boolean;
  pages: string[];
  journal: JournalEntry[];
  plans: Plan[];
  revision: string;
  quoteRevision: string;
};

export function ProjectJournal({
  id, number, project, archived, pages, journal, plans, revision, quoteRevision,
}: Props) {
  const { t } = useT();
  const toast = useToast();
  const [search] = useSearchParams();
  const page = search.get("planche");
  const board = "/moodboard" + (page ? "?planche=" + encodeURIComponent(page) : "");
  const [history, setHistory] = useState({ journal, plans });
  const [record, setRecord] = useState<Plan | "new" | null>(null);
  const [opened, setOpened] = useState<JournalEntry | null>(null);
  const [removing, setRemoving] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Shown | null>(null);
  const quote = `/app/quotes/${id}`;

  async function send(body: FormData) {
    setError(null);
    body.set("revision", revision);
    body.set("quoteRevision", quoteRevision);
    const response = await fetch(quote + "/moodboard/journal", { method: "POST", body });
    const data = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(data?.journal) || !Array.isArray(data?.plans))
      throw new KeyedError(data?.error || "Enregistrement impossible.");
    setHistory({ journal: data.journal, plans: data.plans });
  }

  async function removePlan(plan: Plan) {
    const body = new FormData();
    body.set("intent", "cancel-plan");
    body.set("planId", plan.id);
    setBusy(true);
    try {
      await send(body);
      toast(t("Étape retirée."));
    } catch (e) {
      setError(shownError(e, "Enregistrement impossible."));
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  }

  return (
    <main className="workspace project-journal">
      <Breadcrumb items={[
        { label: t("Devis"), to: "/app/devis" },
        { label: `${number} · ${project}`, to: quote },
        { label: t("Journal du projet") },
      ]} />
      <div className="mx-auto grid min-w-0 max-w-5xl gap-8 wrap-anywhere">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <h1>{t("Journal du projet")}</h1>
          <div className="flex max-w-full flex-wrap gap-2">
            {!archived && (
              <Button asChild variant="secondary" className="min-h-11 max-w-full">
                <Link to={quote + board}>{t("Ouvrir le moodboard")}<ArrowRight aria-hidden="true" /></Link>
              </Button>
            )}
            {!archived && (
              <Button type="button" className="min-h-11 max-w-full" disabled={busy} onClick={() => setRecord("new")}>
                <Plus aria-hidden="true" />{t("Ajouter une étape")}
              </Button>
            )}
          </div>
        </header>
        {error && <p role="alert" className="error">{t(error.text, error.vars)}</p>}
        <section className="grid min-w-0 gap-3" aria-labelledby="upcoming-title">
          <h2 id="upcoming-title">{t("Étapes à venir")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Ces étapes restent privées. Associez les planches du moodboard quand elles sont prêtes.")}
          </p>
          {history.plans.length ? (
            <ol className="m-0 list-none divide-y border-y p-0 text-sm">
              {history.plans.map((plan) => (
                <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={plan.id}>
                  <span className="flex min-w-0 items-center gap-3 font-medium">
                    <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    {plan.title}
                  </span>
                  {!archived && (
                    <div className="flex min-w-0 items-center gap-2">
                      {pages.length > 0 && (
                        <Button type="button" variant="outline" className="min-h-11 shrink"
                          onClick={() => setRecord(plan)}>
                          {t("Associer les planches")}
                          <span className="sr-only">{plan.title}</span>
                        </Button>
                      )}
                      <Button type="button" variant="ghost" className="size-11" aria-label={t("Retirer {name}", { name: plan.title })}
                        disabled={busy} onClick={() => setRemoving(plan)}>
                        <X aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="rounded-lg bg-muted/50 p-4 text-sm">{t("Aucune étape prévue.")}</p>
          )}
        </section>
        <section className="grid min-w-0 gap-3" aria-labelledby="history-title">
          <h2 id="history-title">{t("Tableau des révisions")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Ce tableau apparaît dans le diaporama ou l’export complet uniquement si vous cochez « Inclure le journal ».")}
          </p>
          {history.journal.length ? (
            <div className="divide-y border-y text-sm">
              <div className="journal-row bg-muted/50 font-medium" aria-hidden="true">
                <span>{t("Étape")}</span><span>{t("Date")}</span>
                <span>{t("Modifications")}</span><span className="text-right">{t("Planches")}</span>
              </div>
              <ol className="m-0 list-none divide-y p-0">
                {history.journal.map((entry) => (
                  <li className="journal-row" key={entry.id}>
                    <span className="font-medium">{entry.title}</span>
                    <time className="text-muted-foreground tabular-nums" dateTime={entry.createdAt}>
                      {journalDate(entry.createdAt)}
                    </time>
                    <span>{entry.changes || "—"}</span>
                    <Button type="button" variant="outline" className="min-h-11 max-w-full justify-self-start md:justify-self-end"
                      onClick={() => setOpened(entry)}>
                      {entry.pages.length === 1 ? t("1 planche") : t("{n} planches", { n: entry.pages.length })}
                      <span className="sr-only">{t("Voir les planches de {name}", { name: entry.title })}</span>
                      <ArrowRight aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <p className="rounded-lg bg-muted/50 p-4 text-sm">
              {t("Les étapes apparaîtront ici une fois leurs planches associées.")}
            </p>
          )}
        </section>
      </div>
      {record && (
        <RecordStep titles={[...history.journal, ...history.plans].map((e) => e.title)}
          plan={record === "new" ? null : record} pages={pages} onClose={() => setRecord(null)}
          onRecord={async (body) => {
            await send(body);
            setRecord(null);
            toast(body.get("intent") === "plan" ? t("Étape ajoutée.") : t("Planches conservées dans le journal."));
          }} />
      )}
      {removing && (
        <ConfirmDialog title={t("Retirer {name} ?", { name: removing.title })}
          confirmLabel={t("Retirer")} onConfirm={() => void removePlan(removing)}
          busy={busy} onClose={() => setRemoving(null)}>
          {t("Les planches du moodboard et les révisions existantes restent intactes.")}
        </ConfirmDialog>
      )}
      {opened && <ViewStep entry={opened} quoteId={id} onClose={() => setOpened(null)} />}
    </main>
  );
}
