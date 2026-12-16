import { Toggle } from "~/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import type { JsonInputObject } from "../../domain/json-tree";
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { NETWORK_MESSAGE, shownError, type Shown } from "../../lib/browser-error";
import { KeyedError } from "../../lib/keyed-error";
import type { Vars } from "../../i18n/core";
import { createPortal } from "react-dom";
import { Link, useBlocker, useNavigate } from "react-router";
import equal from "fast-deep-equal";
import {
  MARKER_COLORS,
  MARKER_SIZES,
  PAPERS,
  PEN_COLORS,
  PEN_SIZES,
  PAGE_W,
  TEXT_MAX,
  TEXT_SIZES,
  cleanTitle,
  displayTitle,
  emptyPage,
  encodePage,
  newId,
  placePhoto,
  restoreDraftItem,
  type Item,
  type PageContent,
  type Paper,
} from "../../domain/carnet";
import { FILE_ACCEPT, FILE_MAX_BYTES, PHOTO_MAX_SIDE, acceptedType, formatLabel, formatSize } from "../../domain/notebook";
import type { NotebookFileView, NotebookView } from "../../services/carnets.server";
import {
  DeferredMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "../ui/DeferredMenu";
import { fileUrl as fileUrlOf, projectLabel } from "./links";
import { SheetEditor, type Selection, type Tool } from "./SheetEditor";
import { useCarnetViewport, useClientLayoutEffect } from "./useCarnetViewport";
import { DENSE_INK, PageArt } from "./PageArt";
import { useToast } from "../ui/Toast";
import { useT } from "../../i18n/react";
import { useDialogFocus } from "../useDialogFocus";
import { LIBELLES } from "../../i18n/libelles";
import { jeton } from "../../design/jetons";
import { Input } from "~/components/ui/input";
import { Button } from "~/components/ui/button";

const ConfirmDialog = lazy(() => import("../ui/ConfirmDialog").then(
  ({ ConfirmDialog }) => ({ default: ConfirmDialog }),
  () => ({ default: LocalConfirmation }),
));

type Page = { id: string; version: number; content: PageContent; editorKey?: string };
const editorKey = (page: Page) => page.editorKey ?? page.id;

type Quote = { id: number; number: string | null; title: string; customer: string };
type Status = { kind: "saved" | "saving" | "offline" | "error" | "conflict"; text?: string; vars?: Shown["vars"] };
type Step = { page: string; before: PageContent; after: PageContent };

const STASH = (page: string) => `mikado-carnet-page:${page}`;
const FINGER = "mikado-carnet-doigt";

// Relire les données locales même sans réseau et sans charger le schéma
// serveur. Les anciens formats de trait et de photo seront ajustés ensuite.
function readableItem(item: Item) {
  if (!item || typeof item.id !== "string" || !item.id || item.id.length > 40) return false;
  if (item.t !== "ink" && ![item.x, item.y, item.w].every(Number.isFinite)) return false;
  if (item.t === "photo") return typeof item.file === "string" && !!item.file && item.file.length <= 40 && Number.isFinite(item.h);
  if (!Number.isFinite(item.size) || !/^#[0-9a-f]{6}$/i.test(item.color)) return false;
  if (item.t === "text") return typeof item.text === "string" && item.text.length <= TEXT_MAX
    && item.size >= 8 && item.size <= 120 && item.w >= 40 && item.w <= PAGE_W;
  return item.t === "ink" && (item.tool === "pen" || item.tool === "marker")
    && item.size >= 1 && item.size <= 80 && (item.pr === undefined || typeof item.pr === "boolean")
    && Array.isArray(item.pts) && item.pts.length >= 3 && item.pts.length % 3 === 0 && item.pts.every(Number.isFinite);
}

/** Refus de l'API des carnets, avec son statut HTTP. */
class ApiError extends KeyedError {
  constructor(
    key: string,
    vars: Vars | undefined,
    readonly status: number,
    readonly page?: Page,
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
    throw new ApiError(data.error || "Action impossible.", data.vars, res.status, data.page);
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

function Svg({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" className="cn-svg">
      {children}
    </svg>
  );
}
const icons: Record<
  Tool | "photo" | "undo" | "redo" | "finger" | "more" | "back" | "plus" | "minus" | "read" | "next",
  ReactNode
> = {
  select: <path d="M5 3l10 6-4.5 1.2L13 16l-2 1-2.4-5.6L5 14z" />,
  pen: <path d="M13.5 3.5l3 3L7 16H4v-3zM11.5 5.5l3 3" />,
  marker: <path d="M12 3l5 5-6.5 6.5H6v-4.5zM6 14.5L3.5 17h4" />,
  eraser: <path d="M8 16h9M3.5 12.5l7-7a1.4 1.4 0 0 1 2 0l3 3a1.4 1.4 0 0 1 0 2L11 15H6z M7 9l4.5 4.5" />,
  text: <path d="M4 5V3.5h12V5M10 3.5v13M7.5 16.5h5" />,
  photo: <path d="M3 6.5h3l1.5-2h5l1.5 2h3v9.5H3zM10 13.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z" />,
  undo: <path d="M7 5L3.5 8.5 7 12M3.5 8.5H12a4.5 4.5 0 0 1 0 9H9" />,
  redo: <path d="M13 5l3.5 3.5L13 12M16.5 8.5H8a4.5 4.5 0 0 0 0 9h3" />,
  finger: <path d="M8 10V4.5a1.5 1.5 0 0 1 3 0V9l3.6.8a2 2 0 0 1 1.5 2.3L15.3 17H8.5L5.2 12.6a1.4 1.4 0 0 1 2.2-1.7z" />,
  more: <path d="M5 10h.01M10 10h.01M15 10h.01" strokeWidth={3} />,
  back: <path d="M12.5 4.5L7 10l5.5 5.5" />,
  plus: <path d="M10 4v12M4 10h12" />,
  minus: <path d="M4 10h12" />,
  read: <path d="M10 5.5C8.5 4.3 6.3 4 3.5 4.3v11c2.8-.3 5 0 6.5 1.2 1.5-1.2 3.7-1.5 6.5-1.2v-11C13.7 4 11.5 4.3 10 5.5zM10 5.5v11" />,
  next: <path d="M7.5 4.5L13 10l-5.5 5.5" />,
};

function CarnetMenu({ label, title, photo, modal, offline, children }: {
  label: string;
  title?: string;
  photo?: boolean;
  modal?: boolean;
  offline?: (close: () => void) => ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const heading = useId();

  return (
    <DeferredMenu
      modal={modal}
      trigger={
        <button type="button" className={photo ? "cn-tool" : "cn-icon"} aria-label={label} title={title}>
          {photo ? <Svg size={20}>{icons.photo}</Svg> : <Svg>{icons.more}</Svg>}
        </button>
      }
      // Au premier appui hors ligne, laisser les commandes locales
      // accessibles même si le menu n'a pas encore été téléchargé.
      offline={(close) => createPortal(
        <CarnetDialog labelledBy={heading} onClose={close}>
          <header>
            <h2 id={heading}>{label}</h2>
            <Button type="button" variant="secondary" onClick={close}>{t(LIBELLES.fermer)}</Button>
          </header>
          <p className="cn-dialog-lede">{t(NETWORK_MESSAGE)}</p>
          {offline?.(close)}
        </CarnetDialog>,
        document.body,
      )}
    >
      {children}
    </DeferredMenu>
  );
}

const TOOLS: { key: Tool; label: string }[] = [
  { key: "select", label: "Sélection" },
  { key: "pen", label: "Stylo" },
  { key: "marker", label: "Surligneur" },
  { key: "eraser", label: "Gomme" },
  { key: "text", label: "Texte" },
];

const PHONE = `(max-width: ${jeton("--rupture-599")})`;

export function CarnetEditor({ notebook, quotes }: { notebook: NotebookView; quotes: Quote[] }) {
  const { t: tt, tx } = useT();
  const toast = useToast();
  const id = notebook.id;
  const navigate = useNavigate();
  const fileUrl = useMemo(() => fileUrlOf(id), [id]);
  const [pages, setPages] = useState<Page[]>(notebook.pages);
  // Les points sont déjà dans les données du carnet. Sur les gros dessins,
  // ne pas expédier en plus les contours SVG (près de 6 Mo pour 5 000 traits).

  const [preparing, setPreparing] = useState(() => {
    let strokes = 0;

    for (const page of notebook.pages) {
      for (const item of page.content.items) {
        if (item.t === "ink" && ++strokes > DENSE_INK) return true;
      }
    }

    return false;
  });

  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const [files, setFiles] = useState<NotebookFileView[]>(notebook.files);
  const [title, setTitle] = useState(notebook.title);
  const savedTitle = useRef(notebook.title);
  const titleQueue = useRef(Promise.resolve());
  const [titlePending, setTitlePending] = useState(false);
  const [quote, setQuote] = useState(notebook.quote);
  const [tool, setTool] = useState<Tool>("pen");
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].value);
  const [markerColor, setMarkerColor] = useState<string>(MARKER_COLORS[0].value);
  const [penSize, setPenSize] = useState(1);
  const [markerSize, setMarkerSize] = useState(1);
  const [textSize, setTextSize] = useState(1);
  const [finger, setFinger] = useState(true);
  const [touchy, setTouchy] = useState(false);
  const [reading, setReading] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const [selection, setSelection] = useState<Selection>(null);
  const [sync, setStatus] = useState<Status>({ kind: "saved" });
  const [notice, setNotice] = useState<Shown | null>(null);
  const [panel, setPanel] = useState<"" | "attach" | "files" | "style">("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [uploading, setUploading] = useState<Shown | null>(null);
  const [, setTick] = useState(0);
  const undo = useRef<Step[]>([]);
  const redo = useRef<Step[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const { zoom, setZoom, smaller, larger, step, interruptGesture } = useCarnetViewport(scroller, reading, preparing);
  const sheets = useRef(new Map<string, HTMLDivElement>());
  const copied = useRef<{ id: string; top?: number } | null>(null);

  // Le rendu d'une page dense peut prendre plus d'une image. Attendre la
  // mise à jour des références, puis garder la copie sous la pointe.
  useClientLayoutEffect(() => {
    const target = copied.current;
    if (!target) return;
    const view = scroller.current;
    const sheet = sheets.current.get(target.id);
    copied.current = null;
    if (!view || !sheet) return;
    if (target.top !== undefined) view.scrollTop += sheet.getBoundingClientRect().top - target.top;
    else sheet.scrollIntoView({ block: "start" });
    sheet.querySelector("textarea")?.scrollIntoView({ block: "nearest" });
  }, [pages]);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const docs = useRef<HTMLInputElement>(null);

  const dirty = useRef(new Set<string>());
  // Un ancien brouillon trop grand reste modifiable sur cet appareil sans
  // empêcher les autres pages de se synchroniser.
  const localOnly = useRef(new Set<string>());
  // La page à l'écran reste le brouillon. L'original reprend sa place
  // une fois la copie confirmée, sans interrompre les autres pages.
  const conflicts = useRef(new Map<string, { copyId?: string; sent?: PageContent }>());
  const storageErrors = useRef(new Set<string>());
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    storageErrors.current.size > 0 && currentLocation.pathname !== nextLocation.pathname,
  );
  const mounted = useRef(true);
  const drafts = useRef(new Map<string, { key: string; raw: string }>());
  const failures = useRef(new Map<string, Shown>());
  const [copying, setCopying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const saving = useRef(false);

  // Une ancienne réponse peut arriver après un aller-retour dans la liste
  // des carnets. Ne retirer que la valeur effectivement lue ou écrite ici.
  const forget = useCallback((pageId: string) => {
    const draft = drafts.current.get(pageId);
    if (!draft) return;
    drafts.current.delete(pageId);
    try {
      if (localStorage.getItem(draft.key) === draft.raw) localStorage.removeItem(draft.key);
    } catch {}
  }, []);

  const stash = useCallback((page: Page, json: string, rebase = false) => {
    const copyId = conflicts.current.get(page.id)?.copyId;
    const copy = copyId ? `,"copyId":${JSON.stringify(copyId)}` : "";
    const key = STASH(page.id);
    const raw = `{"base":${page.version}${copy},"content":${json}}`;
    try {
      const previous = drafts.current.get(page.id);
      if (rebase && previous && localStorage.getItem(previous.key) !== previous.raw) return;
      localStorage.setItem(key, raw);
      if (previous && previous.key !== key) forget(page.id);
      drafts.current.set(page.id, { key, raw });
      storageErrors.current.delete(page.id);
    } catch {
      storageErrors.current.add(page.id);
    }
  }, [forget]);

  const clearDraft = useCallback((pageId: string) => {
    storageErrors.current.delete(pageId);
    conflicts.current.delete(pageId);
    failures.current.delete(pageId);
    forget(pageId);
  }, [forget]);

  const flush = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      while (dirty.current.size) {
        const [pageId] = dirty.current;
        dirty.current.delete(pageId);
        const page = pagesRef.current.find((p) => p.id === pageId);

        if (!page || localOnly.current.has(pageId) || conflicts.current.has(pageId)) continue;
        setStatus((s) => (s.kind === "offline" ? s : { kind: "saving" }));
        try {
          const { version } = await api(id, { intent: "save-page", page: pageId, version: page.version, content: page.content });
          setPages((all) => all.map((p) => (p.id === pageId ? { ...p, version } : p)));
          pagesRef.current = pagesRef.current.map((p) => (p.id === pageId ? { ...p, version } : p));

          if (dirty.current.has(pageId) || localOnly.current.has(pageId)) {
            // Le brouillon a changé pendant la requête. Il part maintenant
            // de la version que le serveur vient d'accepter.
            const current = pagesRef.current.find((p) => p.id === pageId);

            if (current && mounted.current) stash(current, JSON.stringify(current.content), true);
          } else clearDraft(pageId);
          if (!mounted.current) return;
        } catch (e) {
          if (!mounted.current) return;
          if (!pagesRef.current.some((p) => p.id === pageId)) continue;
          if (e instanceof ApiError && e.status === 409 && e.page?.id === pageId) {
            conflicts.current.set(pageId, {});
            dirty.current.delete(pageId);
            continue;
          }
          const status = e instanceof ApiError ? e.status : undefined;
          const transient = e instanceof TypeError || !status || status >= 500;
          // Une annulation pendant l'envoi peut avoir remis la page au-delà
          // de la limite. Seules les pages encore synchronisables sont relancées.

          if (transient && localOnly.current.has(pageId)) continue;
          if (transient) {
            dirty.current.add(pageId);
            setStatus({ kind: "offline", text: "Hors ligne : gardé sur cet appareil" });
            clearTimeout(timer.current);
            timer.current = setTimeout(flush, 5000);
            return;
          }
          if (!dirty.current.has(pageId)) failures.current.set(pageId, shownError(e, "Enregistrement impossible."));
        }
      }
      setStatus({ kind: "saved" });
    } finally {
      saving.current = false;
    }
  }, [id, stash, clearDraft]);

  const schedule = useCallback(
    (pageId: string, fits: boolean) => {
      failures.current.delete(pageId);
      if (fits) localOnly.current.delete(pageId);
      else localOnly.current.add(pageId);
      if (!fits || conflicts.current.has(pageId)) {
        dirty.current.delete(pageId);

        return;
      }

      dirty.current.add(pageId);
      setStatus((s) => (s.kind === "offline" ? s : { kind: "saving" }));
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
        const s = JSON.parse(raw);

        if (!Number.isSafeInteger(s.base) || s.base < 0) continue;
        const content: PageContent = s.content;
        if (content?.v !== 1 || !PAPERS.some((paper) => paper.value === content.paper)
          || !Array.isArray(content.items) || !content.items.every(readableItem)) continue;
        const items = content.items.map(restoreDraftItem);
        const draft = { ...content, items };
        const source = { key: STASH(p.id), raw };
        drafts.current.set(p.id, source);
        // Une réponse perdue peut laisser un brouillon déjà enregistré.
        // L’ordre des propriétés diffère entre le dessin local et la version du serveur.
        if (equal(p.content, draft)) {
          clearDraft(p.id);
          continue;
        }
        if (s.base !== p.version) {
          const copyId = typeof s.copyId === "string" && /^[a-z0-9]{20,40}$/.test(s.copyId) && s.copyId !== p.id
            ? s.copyId : undefined;
          const copy = pagesRef.current.find((other) => other.id === copyId);
          if (copy && equal(copy.content, draft)) {
            clearDraft(p.id);
            continue;
          }
          // La copie a été créée, puis le dessin a continué hors ligne.
          // La version zéro garantit que personne ne l'a modifiée depuis.
          if (copy && copy.version === 0 && !localStorage.getItem(STASH(copy.id))) {
            drafts.current.delete(p.id);
            drafts.current.set(copy.id, source);
            restored.push({ ...copy, content: draft });
            continue;
          }
          conflicts.current.set(p.id, { copyId: copy ? undefined : copyId });
        }
        restored.push({ ...p, version: s.base, content: draft });
      } catch {}
    }
    if (restored.length) {
      setPages((all) => all.map((p) => restored.find((r) => r.id === p.id) ?? p));
      pagesRef.current = pagesRef.current.map((p) => restored.find((r) => r.id === p.id) ?? p);
      for (const p of restored) {
        const json = encodePage(p.content);
        // Libérer la clé de l'original seulement après avoir mis les
        // modifications en sécurité sous l'identifiant de la copie.
        if (drafts.current.get(p.id)?.key !== STASH(p.id)) stash(p, json ?? JSON.stringify(p.content));
        latest.current.schedule(p.id, json !== null);
      }
      if (!conflicts.current.size) setNotice({ text: "Brouillon repris." });
    }
  }, [clearDraft, stash]);

  useEffect(() => {
    mounted.current = true;
    const onOnline = () => {
      if (dirty.current.size) latest.current.flush();
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty.current.size || saving.current || storageErrors.current.size || conflicts.current.size) e.preventDefault();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      mounted.current = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("beforeunload", onLeave);
      clearTimeout(timer.current);
      if (dirty.current.size) latest.current.flush();
    };
  }, []);

  const commit = useCallback(
    (pageId: string, content: PageContent, previousText?: PageContent) => {
      const page = pagesRef.current.find((p) => p.id === pageId);
      if (!page) return false;
      const json = encodePage(content);
      const reducing = localOnly.current.has(pageId) && content.items.length < page.content.items.length;

      if (!json && !reducing) {
        setNotice({ text: "Cette page est trop chargée : continuez sur une nouvelle page." });

        return false;
      }

      // Une saisie continue compte pour une seule annulation. Un autre
      // geste ou une nouvelle ouverture du champ commence une autre étape.
      const last = undo.current.at(-1);
      if (last?.page === pageId && last.after === previousText && page.content === previousText) {
        if (content === last.before) undo.current.pop();
        else last.after = content;
      } else undo.current.push({ page: pageId, before: page.content, after: content });
      if (undo.current.length > 80) undo.current.shift();
      redo.current = [];
      pagesRef.current = pagesRef.current.map((p) => (p.id === pageId ? { ...p, content } : p));
      setPages(pagesRef.current);
      stash(page, json ?? JSON.stringify(content));
      schedule(pageId, json !== null);
      setTick((t) => t + 1);

      return true;
    },
    [schedule, stash],
  );

  // Une page supprimée garde son historique : il resservira si « Annuler » la remet.
  const present = (s: Step) => pagesRef.current.some((p) => p.id === s.page);
  const travel = (from: typeof undo, to: typeof undo, key: "before" | "after") => {
    let at = from.current.length - 1;
    while (at >= 0 && !present(from.current[at])) at--;
    if (at < 0) return;
    const [step] = from.current.splice(at, 1);
    to.current.push(step);
    const page = pagesRef.current.find((p) => p.id === step.page)!;
    pagesRef.current = pagesRef.current.map((p) => (p.id === step.page ? { ...p, content: step[key] } : p));
    setPages(pagesRef.current);
    setSelection(null);
    const json = encodePage(step[key]);
    stash(page, json ?? JSON.stringify(step[key]));
    schedule(step.page, json !== null);
    setTick((t) => t + 1);
  };
  const doUndo = () => travel(undo, redo, "before");
  const doRedo = () => travel(redo, undo, "after");

  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
    setPreparing(false);
    setTouchy(coarse);
    // Une feuille neuve est prête à écrire dès son ouverture, même au téléphone.

    if (window.matchMedia(PHONE).matches && pagesRef.current.some((p) => p.content.items.length))
      setReading(true);
    try {
      const saved = localStorage.getItem(FINGER);
      if (saved) setFinger(saved === "oui");
    } catch {}
  }, []);
  const chooseFinger = (on: boolean) => {
    setFinger(on);
    try {
      localStorage.setItem(FINGER, on ? "oui" : "non");
    } catch {}
  };
  const onPen = useCallback(() => {
    let chosen: string | null = null;
    try {
      chosen = localStorage.getItem(FINGER);
    } catch {}
    if (chosen) return;
    chooseFinger(false);
    setNotice({ text: "Stylet détecté : le doigt fait maintenant défiler les pages. Le bouton « Doigt » le change." });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // SAFETY: le raccourci clavier vient de l'élément actif.
      const t = e.target as HTMLElement;

      if (e.defaultPrevented || t.closest('input, textarea, [contenteditable], [role="menu"], [role="dialog"], [role="alertdialog"]')) return;
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        doRedo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection) {
        e.preventDefault();
        removeSelected();
      } else if (e.key === "Escape") setSelection(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const removeSelected = () => {
    if (!selection) return;
    const page = pagesRef.current.find((p) => p.id === selection.page);
    if (!page) return;
    commit(page.id, { ...page.content, items: page.content.items.filter((i) => i.id !== selection.item) });
    setSelection(null);
  };

  const currentPage = () => {
    const box = scroller.current?.getBoundingClientRect();
    if (!box) return pagesRef.current[0]?.id;
    const mid = box.top + box.height / 2;
    let best = pagesRef.current[0]?.id,
      dist = Infinity;
    for (const p of pagesRef.current) {
      const r = sheets.current.get(p.id)?.getBoundingClientRect();
      if (!r) continue;
      const d = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0;
      if (d < dist) {
        dist = d;
        best = p.id;
      }
    }
    return best;
  };

  const addPage = async (after: string | null, paper?: Paper) => {
    const ref = pagesRef.current.find((p) => p.id === after) ?? pagesRef.current[pagesRef.current.length - 1];
    try {
      const { page } = await api(id, { intent: "add-page", after, paper: paper ?? ref?.content.paper ?? "blank" });
      const next = [...pagesRef.current];
      next.splice(page.index, 0, { id: page.id, version: page.version, content: page.content ?? emptyPage() });
      pagesRef.current = next;
      setPages(next);
      requestAnimationFrame(() =>
        sheets.current.get(page.id)?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    } catch (e) {
      setNotice(shownError(e, "Page non ajoutée."));
    }
  };

  const copyDraft = async (page: Page) => {
    const conflict = conflicts.current.get(page.id);
    if (!conflict || copying || localOnly.current.has(page.id)) return;
    setCopying(true);
    try {
      // Rejouer la même insertion si sa réponse est perdue. Les traits
      // plus récents partiront ensuite sur la copie confirmée.
      conflict.copyId ??= crypto.randomUUID().replaceAll("-", "");
      conflict.sent ??= page.content;
      stash(page, JSON.stringify(page.content));
      const { original, copy: saved } = await api(id, {
        intent: "keep-both", page: page.id, copyId: conflict.copyId, content: conflict.sent,
      });
      // Garder le repère du stylet et la feuille qui a capturé le geste
      // jusqu'au lâcher. Le trait en cours fera partie de la copie.
      while (mounted.current && interruptGesture.current) await new Promise(requestAnimationFrame);
      if (!mounted.current) return;
      const current = pagesRef.current.find((p) => p.id === page.id);
      if (!current) return;
      // L'éditeur qui a le focus reste celui du brouillon, y compris si
      // l'on écrit au clavier ou importe une photo pendant la réponse.
      const copy: Page = { id: saved.id, version: saved.version, content: current.content, editorKey: editorKey(current) };
      const restored: Page = { ...original, editorKey: newId() };
      const next = pagesRef.current.map((p) => p.id === page.id ? restored : p);
      next.splice(saved.index, 0, copy);
      copied.current = { id: copy.id, top: sheets.current.get(page.id)?.getBoundingClientRect().top };
      pagesRef.current = next;
      setPages(next);
      // Les gestes faits pendant l'envoi et leur historique appartiennent
      // à la copie. Une annulation ne doit jamais écraser l'original.
      for (const step of [...undo.current, ...redo.current]) {
        if (step.page === page.id) step.page = copy.id;
      }
      setSelection(null);
      localOnly.current.delete(page.id);
      clearDraft(page.id);
      if (current.content !== conflict.sent) {
        const json = encodePage(copy.content);
        stash(copy, json ?? JSON.stringify(copy.content));
        schedule(copy.id, json !== null);
      }
      setReadAt(next.indexOf(copy));
      setNotice(next.at(-1) === copy
        ? { text: "Votre version a été ajoutée en fin de carnet." }
        : { text: "Brouillon copié sur la page {n}.", vars: { n: next.indexOf(copy) + 1 } });
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) conflict.sent = undefined;
      setNotice(shownError(e, "Page non ajoutée."));
    } finally {
      setCopying(false);
    }
  };

  const deletePage = async (pageId: string) => {
    const index = pagesRef.current.findIndex((p) => p.id === pageId);
    const page = pagesRef.current[index];
    if (!page) return;
    try {
      await api(id, { intent: "delete-page", page: pageId });
      dirty.current.delete(pageId);
      localOnly.current.delete(pageId);
      clearDraft(pageId);
      pagesRef.current = pagesRef.current.filter((p) => p.id !== pageId);
      setPages(pagesRef.current);
      setReadAt((n) => Math.min(n, pagesRef.current.length - 1));
      if (selection?.page === pageId) setSelection(null);
      toast(tt("Page {v1} supprimée.", { v1: index + 1 }), () => restorePage(page, index));
    } catch (e) {
      setNotice(shownError(e, "Page non supprimée."));
    }
  };

  const restorePage = async (page: Page, index: number) => {
    try {
      const { page: back } = await api(id, { intent: "restore-page", page: page.id, index, content: page.content });
      const next = [...pagesRef.current];
      next.splice(back.index, 0, { ...page, version: back.version });
      pagesRef.current = next;
      setPages(next);
      setReadAt(back.index);
      requestAnimationFrame(() => sheets.current.get(page.id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e) {
      setNotice(shownError(e, "Page non remise."));
    }
  };

  const setPaper = (pageId: string, paper: Paper) => {
    const page = pagesRef.current.find((p) => p.id === pageId);
    if (page && page.content.paper !== paper) commit(pageId, { ...page.content, paper });
  };

  /* ——— Lecture au téléphone ——— */
  const goTo = (n: number) => {
    setReadAt(Math.max(0, Math.min(n, pagesRef.current.length - 1)));
    scroller.current?.scrollTo(0, 0);
  };
  const startReading = () => {
    setSelection(null);
    setPanel("");
    goTo(pagesRef.current.findIndex((p) => p.id === currentPage()));
    setZoom(1);
    setReading(true);
  };
  const startEditing = () => {
    const pageId = pagesRef.current[readAt]?.id;
    setZoom(1);
    setReading(false);
    requestAnimationFrame(() => pageId && sheets.current.get(pageId)?.scrollIntoView({ block: "start" }));
  };

  /* ——— Photos et documents ——— */
  const uploadOne = async (file: File) => {
    const { fileSchema } = await import("./upload-schema");
    const body = new FormData();
    body.set("intent", "upload");
    body.set("file", file);
    return fileSchema.parse((await api(id, body)).file);
  };

  const addPhotos = async (list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    if (!chosen.length) return;
    const pageId = currentPage();
    const target = pagesRef.current.find((p) => p.id === pageId);
    if (!target) return;
    const destination = () => pagesRef.current.find((p) => editorKey(p) === editorKey(target));
    let done = 0;
    for (const [n, raw] of chosen.entries()) {
      setUploading(
        chosen.length > 1
          ? { text: "Envoi des photos {n}/{total}…", vars: { n: n + 1, total: chosen.length } }
          : { text: "Envoi de la photo…" },
      );
      try {
        const file = await shrink(raw);
        if (!acceptedType(file.name) || !(file.type || "image/").startsWith("image/"))
          throw new KeyedError("« {name} » n'est pas une photo lisible (JPEG, PNG ou WebP).", { name: file.name });
        if (file.size > FILE_MAX_BYTES) throw new KeyedError("« {name} » dépasse 4 Mo.", { name: file.name });
        const f = await uploadOne(file);
        setFiles((all) => [...all, f]);
        const page = destination();
        if (page) {
          const spot = placePhoto(f.width ?? 4, f.height ?? 3, page.content.items.filter((i) => i.t === "photo").length);
          const item = { t: "photo" as const, id: newId(), file: f.id, ...spot };
          commit(page.id, { ...page.content, items: [...page.content.items, item] });
          setTool("select");
          setSelection({ page: page.id, item: item.id });
        }
        done++;
      } catch (e) {
        setNotice(shownError(e, "Photo non envoyée."));
      }
    }
    setUploading(null);
    const page = destination();
    if (done && page) sheets.current.get(page.id)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
      pagesRef.current.forEach((p) => clearDraft(p.id));
      navigate(quote ? `/app/quotes/${quote.id}/carnet` : "/app/carnets", { replace: true });
    } catch (e) {
      setNotice(shownError(e, "Carnet non supprimé."));
    }
  };

  const style = {
    pen: { color: penColor, size: PEN_SIZES[penSize] },
    marker: { color: markerColor, size: MARKER_SIZES[markerSize] },
    text: { color: penColor, size: TEXT_SIZES[textSize] },
  };
  const colors = tool === "marker" ? MARKER_COLORS : PEN_COLORS;
  const color = tool === "marker" ? markerColor : penColor;
  const setColor = tool === "marker" ? setMarkerColor : setPenColor;
  const sizes = tool === "marker" ? MARKER_SIZES : tool === "text" ? TEXT_SIZES : PEN_SIZES;
  const size = tool === "marker" ? markerSize : tool === "text" ? textSize : penSize;
  const setSize = tool === "marker" ? setMarkerSize : tool === "text" ? setTextSize : setPenSize;
  const sizeLabels = tool === "text" ? [tt("Petit"), tt("Moyen"), tt("Grand")] : [tt("Fin"), tt("Moyen"), tt("Épais")];
  const styled = tool === "pen" || tool === "marker" || tool === "text";
  const documents = files.filter((f) => f.kind === "file");
  const pending = pages.findIndex((p) => localOnly.current.has(p.id));
  const conflict = pages.findIndex((p) => conflicts.current.has(p.id) && !localOnly.current.has(p.id));
  const unsafe = pages.findIndex((p) => storageErrors.current.has(p.id));
  const [failure] = failures.current.values();
  let status: Status = titlePending && sync.kind === "saved" ? { kind: "saving" } : sync;
  if (failure) status = { kind: "error", ...failure };
  if (pending >= 0) status = {
    kind: "error", text: "Page {n} sur cet appareil uniquement. Retirez des éléments pour la synchroniser.", vars: { n: pending + 1 },
  };
  if (conflict >= 0) status = { kind: "conflict", text: "Page {n} en conflit. Vous voyez votre brouillon.", vars: { n: conflict + 1 } };
  if (unsafe >= 0) status = {
    kind: "error", text: "Page {n} non enregistrée sur cet appareil. Gardez le carnet ouvert.", vars: { n: unsafe + 1 },
  };
  const statusText =
    status.kind === "saved" ? tt("Enregistré") : status.kind === "saving" ? tt("Enregistrement…") : tt(status.text || "", status.vars);
  const shownTitle = title.trim() || displayTitle("", notebook.createdAt);
  const canUndo = undo.current.some(present);
  const canRedo = redo.current.some(present);
  const shownPages = reading ? pages.slice(readAt, readAt + 1) : pages;

  const styleControls = styled && (
    <>
      <ToggleGroup
        type="single"
        value={color}
        spacing={0.5}
        onValueChange={(next) => { if (next) setColor(next); }}
        aria-label={tt("Couleur")}
      >
        {colors.map((c) => (
          <ToggleGroupItem
            key={c.value}
            value={c.value}
            className="cn-swatch size-8.5 rounded-full p-0"
            aria-label={tt(c.label)}
            title={tt(c.label)}
          >
            <span style={{ background: c.value }} />
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <ToggleGroup
        type="single"
        value={String(size)}
        spacing={0.5}
        onValueChange={(next) => { if (next) setSize(Number(next)); }}
        aria-label={tt("Épaisseur")}
      >
        {sizes.map((s, n) => (
          <ToggleGroupItem
            key={s}
            value={String(n)}
            className="size-8.5 rounded-full p-0"
            aria-label={sizeLabels[n]}
            title={sizeLabels[n]}
          >
            {tool === "text" ? (
              <span className="cn-size-letter" style={{ fontSize: `calc(var(--texte-11) + ${n} * var(--taille-4))` }}>
                A
              </span>
            ) : (
              <span className="cn-size-dot" style={{ width: `calc(var(--taille-4) * ${n + 1})`, height: `calc(var(--taille-4) * ${n + 1})` }} />
            )}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </>
  );

  const zoomControls = (
    <span className="cn-zoom" role="group" aria-label={tt("Zoom")}>
      <button
        type="button"
        className="cn-icon"
        aria-label={tt("Dézoomer")}
        disabled={smaller === undefined}
        onClick={() => smaller !== undefined && step(smaller)}
      >
        <Svg>{icons.minus}</Svg>
      </button>
      <span className="cn-zoom-value">{Math.round(zoom * 100)} %</span>
      <button
        type="button"
        className="cn-icon"
        aria-label={tt("Zoomer")}
        disabled={larger === undefined}
        onClick={() => larger !== undefined && step(larger)}
      >
        <Svg>{icons.plus}</Svg>
      </button>
    </span>
  );

  const zoomStyle: CSSProperties & { "--zoom": number } = { "--zoom": zoom };
  return (
    <main className={`cn-editor${reading ? " cn-reading" : ""}`}>
      <header className="cn-top">
        <Link
          className="cn-back"
          to={quote ? `/app/quotes/${quote.id}/carnet` : "/app/carnets"}
          title={tt("Retour aux carnets")}
          aria-label={tt("Retour aux carnets")}
        >
          <Svg>{icons.back}</Svg>
          <span className="cn-back-label">{tt("Carnets")}</span>
        </Link>
        <div className="cn-title">
          <h1 className="cn-sr">{shownTitle}</h1>
          <Input
            className="h-6 min-h-0 border-transparent px-1 py-0 font-medium shadow-none pointer-coarse:h-8"
            value={title}
            placeholder={displayTitle("", notebook.createdAt)}
            aria-label={tt("Titre du carnet")}
            maxLength={120}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitlePending(true);
            }}
            onBlur={(e) => saveTitle(e.target.value)}
            // SAFETY: l'événement vient de cet input.
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <button
            type="button"
            className={`cn-project${quote ? "" : " none"}`}
            title={quote ? projectLabel(quote) : tt("Sans projet · Rattacher à un projet")}
            onClick={() => setPanel("attach")}
          >
            {quote ? (
              <>
                {quote.number && <span className="cn-project-number">{quote.number}</span>}
                <span className="cn-project-name" data-coupe-admise="nom entier dans « Rattacher à un projet »">{quote.title}</span>
              </>
            ) : (
              <>
                <span className="cn-project-label">{tt("Sans projet · Rattacher à un projet")}</span>
                <span className="cn-project-short">{tt("Sans projet")}</span>
              </>
            )}
          </button>
        </div>
        <span className="cn-spacer" />
        <span className={`cn-status ${status.kind}`} role={status.kind === "conflict" ? "alert" : "status"} title={statusText}>
          {status.kind === "saved" || status.kind === "saving" ? (
            <Svg>{status.kind === "saved" ? <path d="M3 10l5 5 9-10" /> : icons.more}</Svg>
          ) : status.kind === "offline" && (
            <span className="cn-offline-short" aria-hidden="true">{tt("Hors ligne")}</span>
          )}
          <span className="cn-status-text">{statusText}</span>
          {conflict >= 0 && (unsafe < 0 || unsafe === conflict) && (
            <Button variant="secondary" type="button" className="max-w-1/2 shrink px-2" disabled={copying} onClick={() => copyDraft(pages[conflict])}>
              {copying ? tt("Enregistrement…") : tt("Conserver les deux versions")}
            </Button>
          )}
        </span>
        {!reading && (
          <span className="cn-history">
            <button type="button" className="cn-icon" onClick={doUndo} disabled={!canUndo} aria-label={tt("Annuler")} title={tt("Annuler")}>
              <Svg>{icons.undo}</Svg>
            </button>
            <button type="button" className="cn-icon cn-redo" onClick={doRedo} disabled={!canRedo} aria-label={tt("Rétablir")} title={tt("Rétablir")}>
              <Svg>{icons.redo}</Svg>
            </button>
          </span>
        )}
        <CarnetMenu
          modal={false}
          label={tt("Autres actions")}
          title={tt("Autres actions")}
          offline={(close) => (
            <>
              <Button type="button" variant="secondary" onClick={() => { close(); setPanel("files"); }}>
                {tt("Documents joints")}
              </Button>
              {!reading && (
                <>
                  <Button type="button" variant="secondary" disabled={!canRedo} onClick={() => { close(); doRedo(); }}>
                    {tt("Rétablir")}
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => { close(); startReading(); }}>
                    {tt("Lire")}
                  </Button>
                  {touchy && (
                    <Toggle pressed={finger} onPressedChange={chooseFinger}>
                      {tt("Le doigt dessine")}
                    </Toggle>
                  )}
                </>
              )}
            </>
          )}
        >
          <DropdownMenuContent align="end">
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
            {!reading && (
              <DropdownMenuGroup className="cn-narrow-only">
                <DropdownMenuItem disabled={!canRedo} onSelect={doRedo}>{tt("Rétablir")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={startReading}>{tt("Lire")}</DropdownMenuItem>
              </DropdownMenuGroup>
            )}
            {touchy && !reading && (
              <DropdownMenuGroup className="cn-phone-only">
                <DropdownMenuCheckboxItem checked={finger} onCheckedChange={chooseFinger}>
                  {tt("Le doigt dessine")}
                </DropdownMenuCheckboxItem>
              </DropdownMenuGroup>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
              {tt("Supprimer le carnet")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </CarnetMenu>
      </header>

      {reading ? (
        <div className="cn-toolbar-row">
          <span className="cn-read-nav" role="group" aria-label={tt("Pages")}>
            <button type="button" className="cn-icon" aria-label={tt("Page précédente")} disabled={readAt <= 0} onClick={() => goTo(readAt - 1)}>
              <Svg>{icons.back}</Svg>
            </button>
            <span className="cn-read-count">
              {readAt + 1} / {pages.length}
            </span>
            <button
              type="button"
              className="cn-icon"
              aria-label={tt("Page suivante")}
              disabled={readAt >= pages.length - 1}
              onClick={() => goTo(readAt + 1)}
            >
              <Svg>{icons.next}</Svg>
            </button>
          </span>
          <span className="cn-spacer" />
          {zoomControls}
          <button type="button" className="cn-tool" aria-label={tt("Modifier")} title={tt("Modifier")} onClick={startEditing}>
            <Svg size={20}>{icons.pen}</Svg>
          </button>
        </div>
      ) : (
      <div className="cn-toolbar-row">
        <div className="cn-tools" role="toolbar" aria-label={tt("Outils")}>
          <ToggleGroup
            type="single"
            value={tool}
            spacing={0.5}
            aria-label={tt("Outils")}
            onValueChange={(next) => {
              const chosen = TOOLS.find((t) => t.key === next);
              if (!chosen) return;
              setPanel("");
              setTool(chosen.key);
              if (chosen.key !== "select") setSelection(null);
            }}
          >
            {TOOLS.map((t) => (
              <ToggleGroupItem
                key={t.key}
                value={t.key}
                className="h-10 w-9 p-0 sm:w-10 pointer-coarse:h-11"
                aria-label={tt(t.label)}
                title={tt(t.label)}
              >
                <Svg size={20}>{icons[t.key]}</Svg>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <CarnetMenu photo label={tt("Ajouter une photo")} title={tt("Photo")}>
            <DropdownMenuContent align="start">
              {touchy && (
                <DropdownMenuItem onSelect={() => camera.current?.click()}>
                  {tt("Prendre une photo")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => gallery.current?.click()}>
                {touchy ? tt("Choisir dans les photos") : tt("Choisir des photos")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </CarnetMenu>
        </div>
        <div className="cn-style">{styleControls}</div>
        {styled && (
          <button
            type="button"
            className="cn-style-toggle"
            aria-expanded={panel === "style"}
            aria-label={tt("Couleur et épaisseur")}
            onClick={() => setPanel(panel === "style" ? "" : "style")}
          >
            <span className="cn-style-chip" style={{ background: color }} />
          </button>
        )}
        <span className="cn-spacer" />
        {touchy && (
          <Toggle
            className="cn-finger"
            pressed={finger}
            aria-label={tt("Doigt")}
            title={finger ? tt("Le doigt dessine (deux doigts pour déplacer et zoomer)") : tt("Le doigt fait défiler, le stylet dessine")}
            onPressedChange={chooseFinger}
          >
            <Svg size={20}>{icons.finger}</Svg>
            <span className="cn-finger-label">{tt("Doigt")}</span>
          </Toggle>
        )}
        {zoomControls}
        <button type="button" className="cn-tool cn-phone-only" aria-label={tt("Lire")} title={tt("Lire")} onClick={startReading}>
          <Svg size={20}>{icons.read}</Svg>
        </button>
      </div>
      )}
      {panel === "style" && styled && !reading && <div className="cn-style-pop">{styleControls}</div>}

      {(notice || uploading) && (
        <p className="cn-notice" role="status">
          {uploading ? tt(uploading.text, uploading.vars) : notice && tt(notice.text, notice.vars)}
        </p>
      )}

      <div
        ref={scroller}
        className="cn-scroller"
        aria-busy={preparing}
        style={zoomStyle}
        onPointerDown={panel === "style" ? () => setPanel("") : undefined}
      >
        {preparing && (
          <section className="cn-page">
            <PageArt content={emptyPage()} fileUrl={fileUrl} className="cn-preparing">
              <span role="status">{tt("Chargement…")}</span>
            </PageArt>
          </section>
        )}
        {reading &&
          shownPages.map((p) => (
            <section key={p.id} className="cn-page" aria-label={tt("Page {v1}", { v1: readAt + 1 })}>
              <div className="cn-read-sheet">
                <PageArt content={p.content} fileUrl={fileUrl} />
              </div>
            </section>
          ))}
        {!preparing && !reading && pages.map((p, n) => (
          <section key={editorKey(p)} className="cn-page" aria-label={tt("Page {v1}", { v1: n + 1 })}>
            <SheetEditor
              page={p}
              tool={tool}
              style={style}
              finger={finger}
              interruptGesture={interruptGesture}
              selection={selection?.page === p.id ? selection : null}
              onSelect={setSelection}
              onCommit={commit}
              onPen={onPen}
              fileUrl={fileUrl}
              sheetRef={(el) => {
                if (el) sheets.current.set(p.id, el);
                else sheets.current.delete(p.id);
              }}
              selectionActions={(item) => (
                <>
                  {item.t === "photo" && quote && (
                    <Button variant="secondary" type="button" onClick={() => toMoodBoard(item.file)}>
                      {tt("Mood board")}
                    </Button>
                  )}
                  {item.t === "photo" && (
                    <a href={`${fileUrl(item.file)}?telecharger`} download>
                      {tt("Télécharger")}
                    </a>
                  )}
                  <Button variant="destructive" type="button" onClick={removeSelected}>
                    {tt("Retirer")}
                  </Button>
                </>
              )}
            />
            <footer className="cn-page-foot">
              <span>
                {tx("Page {v1} / {length}", { v1: n + 1, length: pages.length })}
              </span>
              <CarnetMenu
                label={tt("Page {v1} : papier, ajouter, supprimer", { v1: n + 1 })}
                offline={(close) => PAPERS.map((paper) => (
                  <Toggle
                    key={paper.value}
                    pressed={paper.value === p.content.paper}
                    onPressedChange={() => { setPaper(p.id, paper.value); close(); }}
                  >
                    {tt(paper.label)}
                  </Toggle>
                ))}
              >
                <DropdownMenuContent side="top" align="end">
                  <DropdownMenuLabel>{tt("Papier")}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={p.content.paper}>
                    {PAPERS.map((paper) => (
                      <DropdownMenuRadioItem
                        key={paper.value}
                        value={paper.value}
                        onSelect={() => setPaper(p.id, paper.value)}
                      >
                        {tt(paper.label)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => addPage(p.id)}>
                    {tt("Insérer une page après")}
                  </DropdownMenuItem>
                  {pages.length > 1 && (
                    <DropdownMenuItem variant="destructive" disabled={conflicts.current.has(p.id)} onSelect={() => deletePage(p.id)}>
                      {tt("Supprimer la page")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </CarnetMenu>
            </footer>
          </section>
        ))}
        {!preparing && !reading && (
          <button type="button" className="cn-add-page" onClick={() => addPage(null)}>
            <Svg>{icons.plus}</Svg> {" "}{tt("Nouvelle page")}
          </button>
        )}
      </div>

      <input ref={camera} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
      <input ref={gallery} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/*" multiple style={{ display: "none" }} onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
      <input ref={docs} type="file" accept={FILE_ACCEPT} multiple style={{ display: "none" }} onChange={(e) => { addDocs(e.target.files); e.target.value = ""; }} />

      {blocker.state === "blocked" && (
        <LocalConfirmation
          title={tt("Quitter sans enregistrer ?")}
          confirmLabel={tt("Quitter")}
          onConfirm={blocker.proceed}
          onClose={blocker.reset}
        >
          {tt("Les modifications en cours seront perdues.")}
        </LocalConfirmation>
      )}
      {confirmDelete && (
        <Suspense fallback={<p role="status" className="cn-notice">{tt("Chargement…")}</p>}>
          <ConfirmDialog
            title={tt("Supprimer ce carnet ?")}
            confirmLabel={tt("Supprimer")}
            danger
            onConfirm={remove}
            onClose={() => setConfirmDelete(false)}
          >
            {tx("« {shownTitle} », ses pages, photos et documents sont effacés pour de bon.", { shownTitle })}
          </ConfirmDialog>
        </Suspense>
      )}
      {panel === "attach" && (
        <AttachDialog quotes={quotes} current={quote?.id ?? null} onPick={attach} onClose={() => setPanel("")} />
      )}
      {panel === "files" && (
        <CarnetDialog labelledBy="cn-files-title" onClose={() => setPanel("")}>
            <header>
              <h2 id="cn-files-title">{tt("Documents joints")}</h2>
              <Button variant="secondary" type="button" onClick={() => setPanel("")}>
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

// En cas de panne du stockage et du réseau, la confirmation de sortie doit
// fonctionner sans télécharger de script, même avant le premier menu.
function LocalConfirmation({ title, children, confirmLabel, onConfirm, onClose }: {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const heading = useId();

  return (
    <CarnetDialog labelledBy={heading} alertDescription={heading + "-description"} onClose={onClose}>
      <h2 id={heading}>{title}</h2>
      <p className="cn-dialog-lede" id={heading + "-description"}>{children}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onClose}>{t("Annuler")}</Button>
        <Button type="button" variant="destructive" onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </CarnetDialog>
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
          <Button variant="secondary" type="button" onClick={onClose}>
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
              <Toggle
                className="h-auto w-full flex-col items-start gap-1 px-3 py-2 text-start whitespace-normal [&_span]:text-inherit"
                pressed={x.id === current}
                onPressedChange={() => onPick(x.id)}
              >
                <strong>{x.title || t("Projet sans nom")}</strong>
                <span>{[x.number, x.customer].filter(Boolean).join(" · ")}</span>
              </Toggle>
            </li>
          ))}
          {!shown.length && <li className="cn-none">{t("Aucun projet trouvé.")}</li>}
        </ul>
    </CarnetDialog>
  );
}

/** Échap ferme la fenêtre. Une confirmation reste ouverte en cas de clic sur le fond. */
function CarnetDialog({
  labelledBy,
  alertDescription,
  onClose,
  initial,
  children,
}: {
  labelledBy: string;
  alertDescription?: string;
  onClose: () => void;
  initial?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box, onClose, initial);
  return (
    <div className="cn-dialog-backdrop" onClick={(e) => !alertDescription && e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        className="cn-dialog"
        role={alertDescription ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={alertDescription}
      >
        {children}
      </div>
    </div>
  );
}

