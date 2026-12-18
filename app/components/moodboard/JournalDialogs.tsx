import { useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { fileName } from "../../domain/moodboard";
import { JOURNAL_CHANGES, JOURNAL_TITLE, journalDate, type JournalEntry } from "../../domain/project-journal";
import { useT } from "../../i18n/react";
import { shownError, type Shown } from "../../lib/browser-error";
import { Modal } from "../quote/Modal";
import { Button } from "../ui/button";
import { DialogError } from "../ui/DialogError";
import { Input } from "../ui/input";
import { NativeSelect } from "../ui/native-select";
import { Textarea } from "../ui/textarea";

export function RecordStep({ entries, count, onClose, onRecord }: {
  entries: JournalEntry[];
  count: number;
  onClose: () => void;
  onRecord: (body: FormData) => Promise<void>;
}) {
  const { t } = useT();
  const [title, setTitle] = useState("");
  const [changes, setChanges] = useState("");
  const [error, setError] = useState<Shown | null>(null);
  const [pending, setPending] = useState(false);
  const request = useRef("");
  const field = useRef<HTMLInputElement>(null);
  const taken = new Set(entries.map((entry) => entry.title.toLowerCase()));
  function next(label: string) {
    for (let n = 1; ; n++) {
      const value = label + " " + String(n).padStart(2, "0");
      if (!taken.has(value.toLowerCase())) return value;
    }
  }
  const suggestions = [
    taken.has(t("Moodboard").toLowerCase()) ? next(t("Moodboard")) : t("Moodboard"),
    next(t("Esquisse")), next(t("Plan 3D")), next(t("Rendu")),
  ];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !title.trim()) return;
    setError(null);
    setPending(true);
    try {
      const body = new FormData();
      request.current ||= crypto.randomUUID();
      body.set("requestId", request.current);
      body.set("title", title.trim());
      body.set("changes", changes.trim());
      body.set("count", String(count));
      await onRecord(body);
    } catch (e) {
      setError(shownError(e, "Enregistrement impossible."));
      setPending(false);
    }
  }

  return (
    <Modal title={t("Enregistrer une étape")} onClose={() => { if (!pending) onClose(); }}>
      <form className="grid min-w-0 gap-5 wrap-anywhere" onSubmit={submit}>
        <div className="grid gap-2">
          <label className="grid gap-2 font-medium">
            {t("Nom de l’étape")}
            <Input required maxLength={JOURNAL_TITLE} value={title} ref={field} disabled={pending}
              onChange={(e) => { setTitle(e.target.value); request.current = ""; }} />
          </label>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((name) => (
              <Button key={name} type="button" variant="secondary" disabled={pending} onClick={() => {
                request.current = "";
                setTitle(name);
                field.current?.focus();
              }}>{name}</Button>
            ))}
          </div>
        </div>
        <label className="grid gap-2">
          <span className="font-medium">{t("Modifications (facultatif)")}</span>
          <Textarea rows={3} maxLength={JOURNAL_CHANGES} value={changes} disabled={pending}
            placeholder={t("Ex. Îlot déplacé et passage élargi côté jardin.")}
            onChange={(e) => { setChanges(e.target.value); request.current = ""; }} />
          <span className="justify-self-end text-xs text-muted-foreground">{changes.length} / {JOURNAL_CHANGES}</span>
        </label>
        <p className="text-sm text-muted-foreground">
          {count === 1 ? t("Une planche sera conservée en lecture seule.") : t("{n} planches seront conservées en lecture seule.", { n: count })}{" "}
          {t("Le nom et les modifications apparaîtront dans le diaporama et les exports complets du moodboard.")}
        </p>
        {error && <DialogError>{t(error.text, error.vars)}</DialogError>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>{t("Annuler")}</Button>
          <Button type="submit" className="max-w-full" disabled={pending || !title.trim()} aria-busy={pending}>
            {pending ? t("Copie des planches…") : t("Enregistrer")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ViewStep({ entry, quoteId, onClose }: {
  entry: JournalEntry;
  quoteId: number;
  onClose: () => void;
}) {
  const { t } = useT();
  const [index, setIndex] = useState(0);
  const [failed, setFailed] = useState(false);
  const page = entry.pages[index];
  const src = `/app/quotes/${quoteId}/moodboard/journal?entry=${entry.id}&page=${index}`;
  function move(i: number) {
    setFailed(false);
    setIndex(i);
  }
  return (
    <Modal wide title={entry.title} onClose={onClose}>
      <div className="grid min-w-0 gap-3 wrap-anywhere">
        <p className="text-sm text-muted-foreground">
          {journalDate(entry.createdAt)} · {t("Lecture seule")}{entry.changes && " · " + entry.changes}
        </p>
        {entry.pages.length > 1 && (
          <div className="flex min-w-0 items-center gap-2">
            <Button type="button" variant="outline" className="size-11" disabled={index === 0}
              aria-label={t("Page précédente")} onClick={() => move(index - 1)}><ChevronLeft /></Button>
            <NativeSelect className="h-11" value={index} aria-label={t("Planches")}
              onChange={(e) => move(Number(e.target.value))}>
              {entry.pages.map((title, i) => <option value={i} key={i}>{i + 1} / {entry.pages.length} · {title}</option>)}
            </NativeSelect>
            <Button type="button" variant="outline" className="size-11" disabled={index + 1 === entry.pages.length}
              aria-label={t("Page suivante")} onClick={() => move(index + 1)}><ChevronRight /></Button>
          </div>
        )}
        <figure className="m-0 grid min-w-0 gap-2">
          {failed ? (
            <DialogError>{t("Planche indisponible. Rouvrez l’étape pour réessayer.")}</DialogError>
          ) : (
            <img key={src} className="aspect-video w-full rounded-md border object-contain"
              src={src} alt={page} onError={() => setFailed(true)} />
          )}
          <figcaption className="text-sm font-medium" aria-live="polite">{page}</figcaption>
        </figure>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!failed && (
            <Button asChild variant="outline" className="min-h-11 max-w-full">
              <a href={src} download={fileName(String(entry.number), entry.title, String(index + 1), page) + ".jpg"}>
                <Download aria-hidden="true" />{t("Télécharger la planche")}
              </a>
            </Button>
          )}
          <Button type="button" className="min-h-11 max-w-full" onClick={onClose}>{t("Retour au journal")}</Button>
        </div>
      </div>
    </Modal>
  );
}
