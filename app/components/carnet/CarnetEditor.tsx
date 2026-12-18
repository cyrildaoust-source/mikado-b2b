import type { JsonInputObject } from "../../domain/json-tree";
import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense, type ReactNode } from "react";
import { shownError, type Shown } from "../../lib/browser-error";
import { KeyedError } from "../../lib/keyed-error";
import type { Vars } from "../../i18n/core";
import equal from "fast-deep-equal";
import { Link, useBlocker, useNavigate } from "react-router";
import { z } from "zod";
import { fileSchema } from "./upload-schema";
import { pageSchema } from "../../domain/carnet-schema";
import {
  displayTitle,
  emptyPage,
  cleanTitle,
  restoreDraftItem,
  encodePage,
  type PageContent,
} from "../../domain/carnet";
import { FILE_ACCEPT, FILE_MAX_BYTES, PHOTO_MAX_SIDE, acceptedType, formatLabel, formatSize } from "../../domain/notebook";
import type { NotebookFileView, NotebookView } from "../../services/carnets.server";
import { fileUrl as fileUrlOf, projectLabel } from "./links";
import { ChevronLeft, ChevronRight, Eye, Pencil, Plus } from "lucide-react";
import { RowMenu } from "../ui/RowMenu";
import { DropdownMenuItem, DropdownMenuSeparator } from "../ui/DeferredMenu";
import { ConfirmDialog } from "../ui/LazyDialogs";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n/react";
import { useDialogFocus } from "../useDialogFocus";
import { LIBELLES } from "../../i18n/libelles";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

const Whiteboard = lazy(() => {
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: location.origin + "/excalidraw/" });
  return import("./Whiteboard.client");
});

type Page = { id: string; version: number; content: PageContent };
type Quote = { id: number; number: string | null; title: string; customer: string };
type Status = { kind: "saved" | "saving" | "offline" | "error"; text?: string; vars?: Shown["vars"] };

const STASH = (page: string) => `mikado-carnet-page:${page}`;

const draftSchema = z.object({
  base: z.number().int().nonnegative(),
  copyId: z.string().regex(/^[a-z0-9]{20,40}$/).optional(),
  content: z.preprocess((value) => {
    // Les anciens carnets acceptaient aussi les photos de moins de 20 px.
    if (!value || typeof value !== "object" || !("items" in value) || !Array.isArray(value.items)) return value;
    return { ...value, items: value.items.map(restoreDraftItem) };
  }, pageSchema),
});

/** Refus de l'API des carnets, avec son statut HTTP. */
class ApiError extends KeyedError {
  constructor(
    key: string,
    vars: Vars | undefined,
    readonly status: number,
  ) {
    super(key, vars);
  }
}

async function api(id: string, body: JsonInputObject | FormData) {
  const isForm = body instanceof FormData;
  const res = await fetch(`/app/carnets/${id}/api`, {
    method: "POST",
    headers: isForm ? undefined : { "Content-Type": "application/json" },
    body: isForm ? body : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({ error: "Réponse illisible du serveur." }));
  if (!res.ok || data.error) {
    throw new ApiError(data.error || "Action impossible.", data.vars, res.status);
  }
  return data;
}

async function shrink(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const png = file.type === "image/png";
  const known = /\.(jpe?g|png|webp)$/i.test(file.name);
  if (scale === 1 && file.size < 2_500_000 && known) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const type = png && file.size < FILE_MAX_BYTES ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.86));
  if (!blob) throw Error("Photo illisible.");
  const base = file.name && !/^image\.\w+$/i.test(file.name) ? file.name.replace(/\.\w+$/, "") : photoName();
  return new File([blob], base + (type === "image/png" ? ".png" : ".jpg"), { type });
}

function photoName() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `Photo ${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}h${p(d.getMinutes())}`;
}

export function CarnetEditor({ notebook, quotes }: { notebook: NotebookView; quotes: Quote[] }) {
  const { t: tt, tx } = useT();
  const toast = useToast();
  const id = notebook.id;
  const navigate = useNavigate();
  const fileUrl = useMemo(() => fileUrlOf(id), [id]);
  const [pages, setPages] = useState<Page[]>(notebook.pages);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const [files, setFiles] = useState<NotebookFileView[]>(notebook.files);
  const [title, setTitle] = useState(notebook.title);
  const [quote, setQuote] = useState(notebook.quote);
  const [ready, setReady] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const thumbnails = useRef(new Map<string, () => Promise<string>>());
  const [reading, setReading] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: "saved" });
  const [notice, setNotice] = useState<Shown | null>(null);
  const [panel, setPanel] = useState<"" | "attach" | "files">("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [uploading, setUploading] = useState<Shown | null>(null);
  const docs = useRef<HTMLInputElement>(null);
  const savedTitle = useRef(notebook.title);
  const titleQueue = useRef(Promise.resolve());
  const [titlePending, setTitlePending] = useState(false);

  const dirty = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const saving = useRef(false);
  const halted = useRef(false);

  const conflicts = useRef(new Set<string>());
  const copies = useRef(new Map<string, { id: string; sent?: PageContent }>());
  const storageErrors = useRef(new Set<string>());
  const drafts = useRef(new Map<string, string>());
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    storageErrors.current.size > 0 && currentLocation.pathname !== nextLocation.pathname,
  );

  const stash = useCallback((page: Page, content: PageContent, rebase = false) => {
    try {
      const key = STASH(page.id);
      if (rebase && drafts.current.has(page.id) && drafts.current.get(page.id) !== localStorage.getItem(key)) return;
      const raw = JSON.stringify({ base: page.version, copyId: copies.current.get(page.id)?.id, content });
      localStorage.setItem(key, raw);
      drafts.current.set(page.id, raw);
      storageErrors.current.delete(page.id);
    } catch {
      storageErrors.current.add(page.id);
    }
  }, []);

  const clearDraft = useCallback((page: Page) => {
    storageErrors.current.delete(page.id);
    const raw = drafts.current.get(page.id);
    drafts.current.delete(page.id);
    try {
      // Ne pas effacer l'écriture d'un autre onglet.
      if (raw && localStorage.getItem(STASH(page.id)) === raw) localStorage.removeItem(STASH(page.id));
    } catch {}
  }, []);
  const [copying, setCopying] = useState(false);

  const flush = useCallback(async () => {
    if (saving.current || halted.current) return;
    saving.current = true;
    try {
      while (dirty.current.size) {
        const [pageId] = dirty.current;
        dirty.current.delete(pageId);
        const page = pagesRef.current.find((p) => p.id === pageId);
        if (!page) continue;
        setStatus({ kind: "saving" });
        try {
          const render = thumbnails.current.get(pageId);
          thumbnails.current.delete(pageId);
          const preview = render ? await render().catch(() => "") : "";
          const content = preview && preview.length <= 180_000 && page.content.scene
            ? { ...page.content, scene: { ...page.content.scene, preview } }
            : page.content;
          const payload = content !== page.content && !encodePage(content) ? page.content : content;
          if (!encodePage(payload)) {
            halted.current = true;
            dirty.current.add(pageId);
            setStatus({ kind: "error", text: "Page {n} sur cet appareil uniquement. Retirez des éléments pour la synchroniser.", vars: { n: pagesRef.current.indexOf(page) + 1 } });
            return;
          }
          const { version } = await api(id, { intent: "save-page", page: pageId, version: page.version, content: payload });
          setPages((all) => all.map((p) => (p.id === pageId ? { ...p, version } : p)));
          pagesRef.current = pagesRef.current.map((p) => (p.id === pageId ? { ...p, version } : p));
          const next = pagesRef.current.find((p) => p.id === pageId);
          if (next && dirty.current.has(pageId)) stash(next, next.content, true);
          else clearDraft(page);
        } catch (e) {
          const status = e instanceof ApiError ? e.status : undefined;
          if (status === 409) {
            conflicts.current.add(pageId);
            dirty.current.delete(pageId);
            continue;
          }
          dirty.current.add(pageId);
          if (e instanceof TypeError || !status || status >= 500) {
            setStatus({ kind: "offline", text: "Hors ligne : gardé sur cet appareil" });
            clearTimeout(timer.current);
            timer.current = setTimeout(flush, 5000);
          } else {
            halted.current = true;
            setStatus({ kind: "error", ...shownError(e, "Enregistrement impossible.") });
          }
          return;
        }
      }
      setStatus({ kind: "saved" });
    } finally {
      saving.current = false;
    }
  }, [id, stash, clearDraft]);

  const schedule = useCallback(
    (pageId: string) => {
      if (conflicts.current.has(pageId)) return;
      dirty.current.add(pageId);
      setStatus((s) => (s.kind === "error" ? s : { kind: "saving" }));
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 700);
    },
    [flush],
  );

  const latest = useRef({ flush, schedule });
  latest.current = { flush, schedule };

  const draftsRead = useRef(false);
  useEffect(() => {
    // Au second passage de l'effet, pagesRef contient déjà les brouillons.
    // Les comparer à eux-mêmes effacerait les copies encore en conflit.
    if (draftsRead.current) return;
    draftsRead.current = true;
    const restored: Page[] = [];
    for (const p of pagesRef.current) {
      try {
        const raw = localStorage.getItem(STASH(p.id));
        if (!raw) continue;
        const s = draftSchema.parse(JSON.parse(raw));
        const copy = s.copyId && pagesRef.current.find((entry) => entry.id === s.copyId);
        if (equal(s.content, p.content) || (copy && equal(copy.content, s.content))) {
          localStorage.removeItem(STASH(p.id));
          continue;
        }
        if (s.copyId && !copy) copies.current.set(p.id, { id: s.copyId });
        if (s.base !== p.version) conflicts.current.add(p.id);
        const draft = { ...p, version: s.base, content: s.content };
        restored.push(draft);
        // Le schéma peut avoir remis les propriétés dans un autre ordre.
        stash(draft, draft.content);
      } catch {}
    }
    if (restored.length) {
      setPages((all) => all.map((p) => restored.find((r) => r.id === p.id) ?? p));
      pagesRef.current = pagesRef.current.map((p) => restored.find((r) => r.id === p.id) ?? p);
      restored.forEach((p) => latest.current.schedule(p.id));
      if (!conflicts.current.size) setNotice({ text: "Brouillon repris." });
    }
    setReady(true);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      if (dirty.current.size) latest.current.flush();
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty.current.size || saving.current || conflicts.current.size) e.preventDefault();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("beforeunload", onLeave);
      clearTimeout(timer.current);
      if (dirty.current.size) latest.current.flush();
    };
  }, []);

  const commit = (page: Page, content: PageContent, preview: () => Promise<string>) => {
    if (pagesRef.current[0]?.id === page.id) thumbnails.current.set(page.id, preview);
    pagesRef.current = pagesRef.current.map((p) => p.id === page.id ? { ...p, content } : p);
    setPages(pagesRef.current);
    stash(page, content);
    halted.current = false;
    schedule(page.id);
  };

  useEffect(() => { setPhoto(null); }, [readAt]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const conflict = pages.find((p) => conflicts.current.has(p.id));
  const keepBoth = async () => {
    if (!conflict || copying) return;
    setCopying(true);
    try {
      const request = copies.current.get(conflict.id) ?? { id: crypto.randomUUID().replaceAll("-", ""), sent: conflict.content };
      request.sent ??= conflict.content;
      copies.current.set(conflict.id, request);
      stash(conflict, conflict.content);
      const { original, copy } = await api(id, { intent: "keep-both", page: conflict.id, copyId: request.id, content: request.sent });
      const current = pagesRef.current.find((p) => p.id === conflict.id) ?? conflict;
      const local = { id: copy.id, version: copy.version, content: current.content };
      const next = pagesRef.current.map((p) => (p.id === conflict.id ? original : p));
      next.splice(copy.index, 0, local);
      pagesRef.current = next;
      setPages(next);
      conflicts.current.delete(conflict.id);
      thumbnails.current.delete(conflict.id);
      copies.current.delete(conflict.id);
      if (current.content !== request.sent) {
        stash(local, local.content);
        schedule(local.id);
      }
      clearDraft(current);
      setReadAt(copy.index);
      setNotice({ text: "Brouillon copié sur la page {n}.", vars: { n: copy.index + 1 } });
    } catch (e) {
      setNotice(shownError(e, "Page non ajoutée."));
    } finally {
      setCopying(false);
    }
  };

  const addPage = async () => {
    try {
      const { page } = await api(id, { intent: "add-page", after: pages[readAt]?.id, paper: "blank" });
      const next = [...pagesRef.current];
      next.splice(page.index, 0, { id: page.id, version: page.version, content: page.content ?? emptyPage() });
      pagesRef.current = next;
      setPages(next);
      setReadAt(page.index);
    } catch (e) {
      setNotice(shownError(e, "Page non ajoutée."));
    }
  };

  const deletePage = async (pageId: string) => {
    const index = pagesRef.current.findIndex((p) => p.id === pageId);
    const page = pagesRef.current[index];
    if (!page) return;
    try {
      await api(id, { intent: "delete-page", page: pageId });
      dirty.current.delete(pageId);
      try {
        localStorage.removeItem(STASH(pageId));
      } catch {}
      pagesRef.current = pagesRef.current.filter((p) => p.id !== pageId);
      setPages(pagesRef.current);
      setReadAt((n) => Math.min(n, pagesRef.current.length - 1));
      thumbnails.current.delete(pageId);
      toast(tt("Page {v1} supprimée.", { v1: index + 1 }), () => restorePage(page, index));
    } catch (e) {
      setNotice(shownError(e, "Page non supprimée."));
    }
  };

  const restorePage = async (page: Page, index: number) => {
    try {
      const { page: back } = await api(id, { intent: "restore-page", page: page.id, index, content: page.content });
      const next = [...pagesRef.current];
      next.splice(back.index, 0, { id: page.id, version: back.version, content: page.content });
      pagesRef.current = next;
      setPages(next);
      setReadAt(back.index);
    } catch (e) {
      setNotice(shownError(e, "Page non remise."));
    }
  };

  /* ——— Photos et documents ——— */
  const uploadOne = async (file: File) => {
    const body = new FormData();
    body.set("intent", "upload");
    body.set("file", file);
    return fileSchema.parse((await api(id, body)).file);
  };

  const addPhoto = async (raw: File) => {
    setUploading({ text: "Envoi de la photo…" });
    try {
      const file = await shrink(raw);
      if (!acceptedType(file.name) || !file.type.startsWith("image/"))
        throw new KeyedError("« {name} » n'est pas une photo lisible (JPEG, PNG ou WebP).", { name: file.name });
      const photo = await uploadOne(file);
      setFiles((all) => [...all, photo]);
      return photo.id;
    } catch (e) {
      setNotice(shownError(e, "Photo non envoyée."));
      throw e;
    } finally {
      setUploading(null);
    }
  };

  const addDocs = async (list: FileList | null) => {
    for (const raw of Array.from(list ?? [])) {
      setUploading({ text: "Envoi de « {name} »…", vars: { name: raw.name } });
      try {
        if (!acceptedType(raw.name)) throw new KeyedError("« {name} » : format non accepté.", { name: raw.name });
        if (raw.size > FILE_MAX_BYTES) throw new KeyedError("« {name} » dépasse 4 Mo.", { name: raw.name });
        const f = await uploadOne(raw);
        setFiles((all) => [...all, f]);
      } catch (e) {
        setNotice(shownError(e, "Document non envoyé."));
      }
    }
    setUploading(null);
  };

  // Le fichier est relu avant d'être retiré : « Annuler » le renvoie tel quel.
  const removeFile = async (file: NotebookFileView) => {
    try {
      const res = await fetch(fileUrl(file.id), { credentials: "same-origin" });
      if (!res.ok) throw Error("Document illisible.");
      const blob = await res.blob();
      await api(id, { intent: "delete-file", file: file.id });
      setFiles((all) => all.filter((f) => f.id !== file.id));
      toast(tt("« {name} » retiré.", { name: file.name }), async () => {
        try {
          const back = await uploadOne(new File([blob], file.name, { type: file.mime }));
          setFiles((all) => [...all, back]);
        } catch (e) {
          setNotice(shownError(e, "Document non remis."));
        }
      });
    } catch (e) {
      setNotice(shownError(e, "Document non retiré."));
    }
  };

  const toMoodBoard = async (fileId: string) => {
    try {
      await api(id, { intent: "to-moodboard", file: fileId });
      setNotice({ text: "Photo ajoutée au mood board du projet." });
    } catch (e) {
      setNotice(shownError(e, "Photo non ajoutée au mood board."));
    }
  };

  const saveTitle = (value: string) => {
    const name = cleanTitle(value);
    setTitle(name);
    // Deux validations rapides doivent aussi partir dans l'ordre A → B → A.
    const pending = titleQueue.current.then(async () => {
      if (name === savedTitle.current) return;
      try {
        await api(id, { intent: "rename", title: name });
        savedTitle.current = name;
      } catch (e) {
        setNotice(shownError(e, "Titre non enregistré."));
        setTitle((current) => current === name ? savedTitle.current : current);
      }
    });
    titleQueue.current = pending;
    pending.then(() => {
      if (titleQueue.current === pending) setTitlePending(false);
    });
  };

  const attach = async (quoteId: number | null) => {
    try {
      await api(id, { intent: "attach", quote: quoteId });
      const q = quotes.find((x) => x.id === quoteId);
      setQuote(q ? { id: q.id, number: q.number, title: q.title, customer: q.customer, status: "draft" } : null);
      setPanel("");
      setNotice(q ? { text: "Carnet rattaché à {name}.", vars: { name: projectLabel(q) } } : { text: "Carnet détaché du projet." });
    } catch (e) {
      setNotice(shownError(e, "Rattachement impossible."));
    }
  };

  const remove = async () => {
    try {
      await api(id, { intent: "delete" });
      dirty.current.clear();
      pagesRef.current.forEach((p) => {
        try {
          localStorage.removeItem(STASH(p.id));
        } catch {}
      });
      navigate(quote ? `/app/quotes/${quote.id}/carnet` : "/app/carnets", { replace: true });
    } catch (e) {
      setNotice(shownError(e, "Carnet non supprimé."));
    }
  };

  const page = pages[readAt];
  const documents = files.filter((f) => f.kind === "file");
  const unsafe = pages.findIndex((p) => storageErrors.current.has(p.id));
  const statusText =
    unsafe >= 0 && status.kind === "offline" ? tt("Hors ligne") :
    status.kind === "saved" && !titlePending ? tt("Enregistré") : titlePending || status.kind === "saving" ? tt("Enregistrement…") : tt(status.text || "", status.vars);
  const shownTitle = title.trim() || displayTitle("", notebook.createdAt);
  return (
    <main className="cn-editor">
      <header className="cn-top">
        <Link
          className="cn-back"
          to={quote ? `/app/quotes/${quote.id}/carnet` : "/app/carnets"}
          title={tt("Retour aux carnets")}
          aria-label={tt("Retour aux carnets")}
        >
          <ChevronLeft size={18} aria-hidden />
          <span className="cn-back-label">{tt("Carnets")}</span>
        </Link>
        <div className="cn-title">
          <h1 className="cn-sr">{shownTitle}</h1>
          <Input
            className="cn-title-input h-6 min-h-0 rounded-md border-transparent bg-transparent px-1 py-0 text-ellipsis shadow-none focus-visible:border-primary focus-visible:ring-0"
            value={title}
            placeholder={displayTitle("", notebook.createdAt)}
            aria-label={tt("Titre du carnet")}
            maxLength={120}
            onChange={(e) => { setTitle(e.target.value); setTitlePending(true); }}
            onBlur={(e) => saveTitle(e.target.value)}
            // SAFETY: l'événement vient de cet input.
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <button
            type="button"
            className={`cn-project${quote ? "" : " none"}`}
            title={quote ? projectLabel(quote) : undefined}
            onClick={() => setPanel("attach")}
          >
            {quote ? (
              <>
                {quote.number && <span className="cn-project-number">{quote.number}</span>}
                <span className="cn-project-name" data-coupe-admise="nom entier dans « Rattacher à un projet »">{quote.title}</span>
              </>
            ) : (
              tt("Sans projet · Rattacher à un projet")
            )}
          </button>
        </div>
        <span className="cn-spacer" />
        <span className={`cn-status ${status.kind}`} role="status">
          {!conflict && statusText}
        </span>
        <RowMenu label={tt("Autres actions")} className="cn-more">
          <DropdownMenuItem onSelect={() => setPanel("files")}>
            {tx("Documents joints{v1}", { v1: documents.length ? ` (${documents.length})` : "" })}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPanel("attach")}>
            {quote ? tt("Changer de projet") : tt("Rattacher à un projet")}
          </DropdownMenuItem>
          {quote && (
            <DropdownMenuItem asChild>
              <Link to={`/app/quotes/${quote.id}`}>{tt("Ouvrir le devis")}</Link>
            </DropdownMenuItem>
          )}
          {!reading && page && pages.length > 1 && (
            <DropdownMenuItem disabled={status.kind !== "saved" || !!conflict} onSelect={() => deletePage(page.id)}>
              {tt("Supprimer cette page")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
            {tt("Supprimer le carnet")}
          </DropdownMenuItem>
        </RowMenu>
      </header>

      {unsafe >= 0 && <p className="cn-notice" role="alert">
        {tt("Page {n} non enregistrée sur cet appareil. Gardez le carnet ouvert.", { n: unsafe + 1 })}
      </p>}
      {conflict && (
        <div className="cn-warning" role="alert">
          <span>{tt("Page {n} en conflit. Vous voyez votre brouillon.", { n: pages.indexOf(conflict) + 1 })}</span>
          <Button variant="secondary" type="button" onClick={keepBoth} disabled={copying}>
            {copying ? tt("Enregistrement…") : tt("Conserver les deux versions")}
          </Button>
        </div>
      )}

      <div className="cn-toolbar-row">
        <span className="cn-read-nav" role="group" aria-label={tt("Pages")}>
          <button type="button" className="cn-icon" aria-label={tt("Page précédente")}
            disabled={readAt <= 0} onClick={() => setReadAt(readAt - 1)}>
            <ChevronLeft size={18} aria-hidden />
          </button>
          <span className="cn-read-count">{readAt + 1} / {pages.length}</span>
          <button type="button" className="cn-icon" aria-label={tt("Page suivante")}
            disabled={readAt >= pages.length - 1} onClick={() => setReadAt(readAt + 1)}>
            <ChevronRight size={18} aria-hidden />
          </button>
        </span>
        {!reading && (
          <button type="button" className="cn-icon" title={tt("Nouvelle page")}
            aria-label={tt("Nouvelle page")} onClick={addPage}>
            <Plus size={18} aria-hidden />
          </button>
        )}
        <span className="cn-spacer" />
        {photo && quote && (
          <button type="button" className="cn-tool" onClick={() => toMoodBoard(photo)}>
            {tt("Mood board")}
          </button>
        )}
        <button type="button" className="cn-icon" onClick={() => setReading(!reading)}
          title={reading ? tt("Modifier") : tt("Lire")} aria-label={reading ? tt("Modifier") : tt("Lire")}>
          {reading ? <Pencil size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      </div>

      {(notice || uploading) && (
        <p className="cn-notice" role="status">
          {uploading ? tt(uploading.text, uploading.vars) : notice && tt(notice.text, notice.vars)}
        </p>
      )}

      <section className="cn-whiteboard" aria-label={tt("Page {v1}", { v1: readAt + 1 })}>
        {ready && page && (
          <Suspense fallback={<p role="status">{tt("Chargement…")}</p>}>
            <Whiteboard key={page.id} content={page.content} readOnly={reading}
              fileUrl={fileUrl} onPhoto={addPhoto} onSelection={setPhoto}
              onSave={(content, preview) => commit(page, content, preview)} />
          </Suspense>
        )}
      </section>

      <input ref={docs} type="file" accept={FILE_ACCEPT} multiple style={{ display: "none" }} onChange={(e) => { addDocs(e.target.files); e.target.value = ""; }} />

      {/* L’avertissement de perte doit rester utilisable même sans réseau. */}
      {blocker.state === "blocked" && (
        <CarnetDialog labelledBy="cn-leave-title" alertMessageId="cn-leave-message" onClose={blocker.reset}>
          <h2 id="cn-leave-title">{tt("Quitter sans enregistrer ?")}</h2>
          <p id="cn-leave-message" className="cn-dialog-lede">{tt("Les modifications en cours seront perdues.")}</p>
          <div className="modal-actions">
            <Button type="button" variant="ghost" onClick={blocker.reset}>{tt("Annuler")}</Button>
            <Button type="button" onClick={blocker.proceed}>{tt("Quitter")}</Button>
          </div>
        </CarnetDialog>
      )}
      {confirmDelete && (
        <ConfirmDialog
          title={tt("Supprimer ce carnet ?")}
          confirmLabel={tt("Supprimer")}
          danger
          onConfirm={remove}
          onClose={() => setConfirmDelete(false)}
        >
          {tx("« {shownTitle} », ses pages, photos et documents sont effacés pour de bon.", { shownTitle })}
        </ConfirmDialog>
      )}
      {panel === "attach" && (
        <AttachDialog quotes={quotes} current={quote?.id ?? null} onPick={attach} onClose={() => setPanel("")} />
      )}
      {panel === "files" && (
        <CarnetDialog labelledBy="cn-files-title" onClose={() => setPanel("")}>
            <header>
              <h2 id="cn-files-title">{tt("Documents joints")}</h2>
              <Button variant="secondary" className="min-h-touch" type="button" onClick={() => setPanel("")}>
                {tt(LIBELLES.fermer)}
              </Button>
            </header>
            <p className="cn-dialog-lede">{tt("Plans, relevés, devis d'artisans : 4 Mo au plus par fichier.")}</p>
            {documents.length ? (
              <ul className="cn-docs">
                {documents.map((f) => (
                  <li key={f.id}>
                    <span className="cn-doc-badge">{formatLabel(f.name)}</span>
                    <a href={fileUrl(f.id)} target="_blank" rel="noreferrer" className="cn-doc-name">
                      {f.name}
                    </a>
                    <span className="cn-doc-size">{formatSize(f.size)}</span>
                    <Button variant="secondary" type="button" onClick={() => removeFile(f)}>
                    {tt("Retirer")}
                  </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="cn-none">{tt("Aucun document joint.")}</p>
            )}
            <Button type="button" onClick={() => docs.current?.click()}>
              {tt("Joindre un document")}
            </Button>
        </CarnetDialog>
      )}
    </main>
  );
}

function AttachDialog({
  quotes,
  current,
  onPick,
  onClose,
}: {
  quotes: Quote[];
  current: number | null;
  onPick: (id: number | null) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [q, setQ] = useState("");

  const term = q.trim().toLowerCase();
  const shown = quotes.filter((x) => !term || `${x.number} ${x.title} ${x.customer}`.toLowerCase().includes(term)).slice(0, 60);
  return (
    <CarnetDialog labelledBy="cn-attach-title" onClose={onClose} initial=".cn-search">
        <header>
          <h2 id="cn-attach-title">{t("Rattacher à un projet")}</h2>
          <Button variant="secondary" className="min-h-touch" type="button" onClick={onClose}>
            {t(LIBELLES.fermer)}
          </Button>
        </header>
        <p className="cn-dialog-lede">
          {t("Visible depuis le devis, jamais chez le client.")}
        </p>
        <Input
          type="search"
          className="cn-search"
          placeholder={t("Numéro, projet ou client")}
          aria-label={t("Chercher un projet")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <ul className="cn-quotes">
          {current !== null && (
            <li>
              <Button variant="secondary" type="button" onClick={() => onPick(null)}>
                <strong>{t("Sans projet")}</strong>
                <span>{t("Détacher le carnet du projet actuel")}</span>
              </Button>
            </li>
          )}
          {shown.map((x) => (
            <li key={x.id}>
              <button type="button" aria-pressed={x.id === current} onClick={() => onPick(x.id)}>
                <strong>{x.title || t("Projet sans nom")}</strong>
                <span>{[x.number, x.customer].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          ))}
          {!shown.length && <li className="cn-none">{t("Aucun projet trouvé.")}</li>}
        </ul>
    </CarnetDialog>
  );
}

/** Fenêtre du carnet : fond cliquable, focus gardé dedans, Échap ferme. */
function CarnetDialog({
  labelledBy,
  onClose,
  initial,
  alertMessageId,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  initial?: string;
  alertMessageId?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box, onClose, initial);
  return (
    <div className="cn-dialog-backdrop" onClick={(e) => !alertMessageId && e.target === e.currentTarget && onClose()}>
      <div ref={box} className="cn-dialog" role={alertMessageId ? "alertdialog" : "dialog"} aria-modal="true"
        aria-labelledby={labelledBy} aria-describedby={alertMessageId}>
        {children}
      </div>
    </div>
  );
}

