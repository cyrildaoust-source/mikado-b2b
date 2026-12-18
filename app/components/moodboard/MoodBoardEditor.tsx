import { shrink } from "../../lib/shrink";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Toggle } from "~/components/ui/toggle";
import { BookOpen, Check, Pencil } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { shownError, type Shown } from "../../lib/browser-error";
import { KeyedError } from "../../lib/keyed-error";
import { useNonce } from "../../lib/nonce";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Upload } from "../../domain/moodboard-schema";
import { BoardView } from "./BoardView";
import { Checkbox } from "../ui/checkbox";
import { namedBoards, type JournalEntry } from "../../domain/project-journal";
import { textEditorStyle } from "../textEditorStyle";
import { AlignLeft, AlignCenter, AlignRight, Undo2, Redo2, Trash2 } from "lucide-react";
import { useToast } from "../ui/Toast";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  TooltipButton,
} from "../ui/DeferredMenu";
import { RowMenu } from "../ui/RowMenu";
import { Hint } from "../ui/HintButton";
import type { LibraryEntry } from "../../domain/library";
import {
  applyCrop,
  autoLayout,
  BACKGROUNDS,
  blankPage,
  BOARD_RATIO,
  boardImagePath,
  catalogRatio,
  duplicatePage,
  frameRatio,
  freeSpot,
  isDark,
  keepInside,
  layoutPhotos,
  MAX_BOARD_TEXT,
  mergePages,
  newId,
  photoHeight,
  replacePhoto,
  resize,
  restack,
  roomOf,
  roomPages,
  sized,
  snapToGrid,
  sourceRatio,
  stepSize,
  TEXT_STYLES,
  type Board,
  type BoardItem,
  type BoardSection,
  type Crop,
  type MoodState,
  type PaletteItem,
  WHOLE_PROJECT,
} from "../../domain/moodboard";
import { useT } from "../../i18n/react";
import { isKeyOf } from "../../domain/one-of";
import { LIBELLES } from "../../i18n/libelles";
import {
  ELASTIC,
  afterTransition,
  currentXY,
  SNAP_BACK,
  prefersReducedMotion,
} from "../gestures";
import { jeton } from "../../design/jetons";
import { Textarea } from "~/components/ui/textarea";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { NativeSelect } from "~/components/ui/native-select";

const loadPresenter = () => import("./Presenter");
const loadCrop = () => import("./CropDialog");
const loadModal = () => import("../quote/Modal");
const loadMaterials = () => import("./Materials");
const loadCaption = () => import("./MaterialCaption");

// Si le réseau tombe avant la première ouverture du menu, les commandes
// qui modifient seulement la planche restent disponibles au doigt.
type LocalAction = { label: string; run: () => void; disabled?: boolean };

function LocalActions({ title, actions, close }: {
  title: string;
  actions: LocalAction[];
  close: () => void;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return createPortal(
    <dialog role="dialog" ref={ref} aria-label={title} onCancel={close}>
      <div className="grid gap-2">
        <h2>{title}</h2>
        {actions.map(({ label, run, disabled }, i) => (
          <Button type="button" variant="secondary" key={i} disabled={disabled}
            className="h-auto min-h-11 whitespace-normal break-words"
            onClick={() => { close(); run(); }}>
            {label}
          </Button>
        ))}
        <Button type="button" variant="ghost" onClick={close}>{t(LIBELLES.fermer)}</Button>
      </div>
    </dialog>,
    document.body,
  );
}

function warm<T>(load: () => Promise<T>) {
  if (navigator.onLine) void load().catch(() => {});
}

// Un échec de chargement laisse la planche et ses modifications intactes.
// Le résultat d'un appui annulé ne doit pas ouvrir une fenêtre plus tard.
function useTool<T>(load: () => Promise<T>, active: boolean, fail: () => void) {
  const [tool, setTool] = useState<T>();

  useEffect(() => {
    if (!active || tool) return;
    if (!navigator.onLine) {
      fail();
      return;
    }

    let current = true;
    load().then(
      (next) => { if (current) setTool(next); },
      () => { if (current) fail(); },
    );

    return () => { current = false; };
  }, [active, tool, load, fail]);

  return tool;
}

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// Le serveur ne connaît ni le pointeur ni les préférences locales. Poser la
// classe de la colonne avant même que le navigateur ne rencontre la planche.
const LIBRARY_KEY = "mood-library";
const LIBRARY_DEFAULT = `(pointer: fine), (max-width: ${jeton("--rupture-1000")})`;
const libraryInit = `{
  let pref;
  try { pref = localStorage.getItem("${LIBRARY_KEY}") } catch {}
  if (pref === "0" || (pref !== "1" && !matchMedia("${LIBRARY_DEFAULT}").matches))
    document.currentScript.parentElement.classList.add("mbe-library-closed");
}`;

function isSaveReply(value: unknown): value is { ok: boolean; revision: string } {
  return typeof value === "object" && value !== null &&
    "ok" in value && typeof value.ok === "boolean" &&
    "revision" in value && typeof value.revision === "string" && value.revision.length === 64;
}

type Props = {
  id: number;
  number: string;
  project: string;
  client: string;
  sections: BoardSection[];
  journal: JournalEntry[];
  mood: MoodState;
  createdFirstRoom: boolean;
  revision: string;
  uploads: Upload[];
  library?: LibraryEntry[];
  libraryTotals?: Record<string, number>;
};
type Gesture = {
  pointerId: number;
  id: string;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  item: BoardItem;
  rect: DOMRect;
  moved: boolean;
  wasSelected: boolean;
  slop: number;
  /** Élément à l'écran : le geste écrit sur lui, sans rendu React. */
  el: HTMLElement | null;
  /** Dernière place valable (dans la planche), retenue au lâcher. */
  last: BoardItem | null;
};

const TAGS: Record<PaletteItem["tag"], string> = {
  produit: "Produit",
  alternative: "Alternative",
  option: "Option",
  ambiance: "Ambiance",
  ajout: "Ajoutée",
  finition: "Finition",
};
const INKS = [jeton("--couleur-16181a"), jeton("--couleur-5f5d58"), jeton("--couleur-8a6a3d"), jeton("--couleur-ffffff")];
const INK_NAMES: ReadonlyMap<string, string> = new Map([
  [jeton("--couleur-16181a"), "noir"],
  [jeton("--couleur-5f5d58"), "gris"],
  [jeton("--couleur-8a6a3d"), "laiton"],
  [jeton("--couleur-ffffff"), "blanc"],
]);
const inkName = (c: string) => INK_NAMES.get(c) ?? "";
const ALIGNS = [
  { value: "left", label: "Aligner à gauche" },
  { value: "center", label: "Centrer" },
  { value: "right", label: "Aligner à droite" },
] as const;

function AlignIcon({ align }: { align: "left" | "center" | "right" }) {
  const Align = { left: AlignLeft, center: AlignCenter, right: AlignRight }[align];
  return <Align className="icone-16" aria-hidden="true" />;
}


/** Nouveau fond : les textes aux couleurs par défaut restent lisibles. */
const SWAP: ReadonlyMap<string, string> = new Map([
  [jeton("--couleur-16181a"), jeton("--couleur-ffffff")],
  [jeton("--couleur-ffffff"), jeton("--couleur-16181a")],
  [jeton("--couleur-5f5d58"), jeton("--couleur-d6d3cc")],
  [jeton("--couleur-d6d3cc"), jeton("--couleur-5f5d58")],
]);
function withBackground(b: Board, background: string): Board {
  if (isDark(b.background) === isDark(background)) return { ...b, background };
  return {
    ...b,
    background,
    itemsBackToFront: b.itemsBackToFront.map((i) =>
      i.kind === "text" && SWAP.get(i.color) ? { ...i, color: SWAP.get(i.color) ?? i.color } : i,
    ),
  };
}

export function MoodBoardEditor({
  id,
  number,
  project,
  client,
  sections,
  journal,
  mood,
  createdFirstRoom,
  revision,
  uploads: initialUploads,
  library: libraryHead = [],
  libraryTotals,
}: Props) {
  const { t: tt, tx } = useT();
  const nonce = useNonce();
  const [libraryAll, setLibraryAll] = useState<LibraryEntry[] | null>(null);
  const libraryAsked = useRef(false);
  const loadLibrary = useCallback(() => {
    if (libraryAsked.current) return;
    libraryAsked.current = true;
    fetch("/app/matieres/liste", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(async (rows) => {
        const { readLibraryRows } = await import("../../domain/library-rows");
        setLibraryAll(readLibraryRows(rows));
      })
      .catch(() => {
        libraryAsked.current = false;
      });
  }, []);
  const library = libraryAll ?? libraryHead;
  const [boards, setBoards] = useState<Board[]>(mood.boards);
  const firstRoom = sections.find((s) => s.key !== WHOLE_PROJECT)?.key || "";
  const navigate = useNavigate();
  // Après un détour par le journal, reprendre la planche si elle existe toujours.
  const [search] = useSearchParams();
  const requested = search.get("planche");
  const target = mood.boards.find((b) => b.key === requested);
  const room = target ? roomOf(target) : requested;
  const initialRoom = room && sections.some((s) => s.key === room) ? room : firstRoom;
  const [key, setKey] = useState(initialRoom);
  const [page, setPage] = useState(target && room === initialRoom ? target.key : initialRoom);
  const overview = key === WHOLE_PROJECT;
  // Le choix est propre à une seule sortie. On ne joint jamais une étape
  // enregistrée par un collègue après la sélection dans cet onglet.
  const [included, setIncluded] = useState<JournalEntry[]>([]);
  const [inPresentation, setInPresentation] = useState<JournalEntry[]>([]);
  const openRoom = (room: string, pageKey = room) => {
    setKey(room);
    setPage(pageKey);
    setSelected(null);
    setEditing(null);
    setReplacing(null);
  };
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [past, setPast] = useState<Board[][]>([]);
  const [future, setFuture] = useState<Board[][]>([]);
  const [uploads, setUploads] = useState(initialUploads);
  const [status, setStatus] = useState<"saved" | "saving" | "error">("saved");
  const [message, setMessage] = useState<
    (Shown & { tone: "error"; save?: boolean }) | null
  >(null);
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [photoTag, setPhotoTag] = useState<PaletteItem["tag"] | null>(null);
  const [shelf, setShelf] = useState<"photos" | "matieres">("photos");
  const materialInput = useRef<HTMLInputElement>(null);
  const [libraryQuery, setLibraryQuery] = useState("");
  const boardRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const ratios = useRef(new Map<string, number>());
  const fileInput = useRef<HTMLInputElement>(null);
  // Bibliothèque : colonne repliable (ordinateur, iPad paysage), panneau bas
  // à deux hauteurs, mi-hauteur ou plein (iPad portrait, téléphone ; constat 22).
  // Avant de connaître la taille de l'écran, le CSS garde la planche visible.
  const [libraryChoice, setLibraryChoice] = useState<boolean>();
  const libraryOpen = libraryChoice ?? true;
  const [sheetFull, setSheetFull] = useState(false);
  // Aide des gestes : montrée à la première visite, puis rangée.
  const [hintSeen, setHintSeen] = useState(true);
  const [presenting, setPresenting] = useState(false);
  const [caption, setCaption] = useState<string | null>(null);
  const [confirmRecompose, setConfirmRecompose] = useState(false);
  const [cropping, setCropping] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const libraryRef = useRef<HTMLElement>(null);

  const section = sections.find((s) => s.key === key);
  const board: Board = boards.find((b) => b.key === page) || {
    key: page,
    background: jeton("--couleur-ffffff"),
    itemsBackToFront: [],
  };
  const pages = roomPages(boards, key);
  const item = board.itemsBackToFront.find((i) => i.id === selected) || null;
  const toolsKind = item?.kind || "board";
  const captionOpen = !!item && item.id === caption;
  const closeTool = useCallback(() => {
    setPresenting(false);
    setCropping(null);
    setCaption(null);
    setConfirmRecompose(false);
  }, []);
  const toolError = useCallback(() => {
    closeTool();
    setMessage((m) => m?.save ? m : { tone: "error", text: "Connexion interrompue. Vérifiez votre réseau, puis réessayez." });
  }, [closeTool]);
  const materialsError = useCallback(() => {
    setShelf("photos");
    setMessage((m) => m?.save ? m : { tone: "error", text: "Connexion interrompue. Vérifiez votre réseau, puis réessayez." });
  }, []);
  const Presenter = useTool(loadPresenter, presenting, toolError)?.Presenter;
  const CropDialog = useTool(loadCrop, !!cropping, toolError)?.CropDialog;
  const Modal = useTool(loadModal, confirmRecompose, toolError)?.Modal;
  const MaterialCaption = useTool(loadCaption, captionOpen, toolError)?.default;
  const Materials = useTool(loadMaterials, shelf === "matieres", materialsError)?.default;
  const opening = (presenting && !Presenter) || (!!cropping && !CropDialog) ||
    (captionOpen && !MaterialCaption) || (confirmRecompose && !Modal);

  useEffect(() => {
    if (!opening) return;

    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();

      if (event.key === "Escape" || event.key === "Tab") closeTool();
    };
    document.addEventListener("keydown", cancel);
    document.addEventListener("pointerdown", closeTool, true);

    return () => {
      document.removeEventListener("keydown", cancel);
      document.removeEventListener("pointerdown", closeTool, true);
    };
  }, [opening, closeTool]);

  useClientLayoutEffect(() => {
    const media = matchMedia(LIBRARY_DEFAULT);
    const limit = jeton("--rupture-520");
    const compact = matchMedia(`(max-width: ${limit}) and (max-height: ${limit})`);

    // Montrer d'abord la planche si les volets se superposent. Une rotation
    // retrouve la préférence enregistrée dès que les deux panneaux tiennent.
    const layout = () => {
      setSheetFull(false);
      if (compact.matches) return setLibraryChoice(false);
      let pref;
      try {
        pref = localStorage.getItem(LIBRARY_KEY);
      } catch {
        // Les réglages par défaut restent utilisables sans stockage.
      }
      setLibraryChoice(pref === "1" || (pref !== "0" && media.matches));
    };

    layout();
    try {
      setHintSeen(localStorage.getItem("mood-aide-vue") === "1");
    } catch {}
    compact.addEventListener("change", layout);
    media.addEventListener("change", layout);
    return () => {
      compact.removeEventListener("change", layout);
      media.removeEventListener("change", layout);
    };
  }, []);
  const closeHint = () => {
    setHintSeen(true);
    try {
      localStorage.setItem("mood-aide-vue", "1");
    } catch {
      /* rien */
    }
  };
  const toggleLibrary = (open = !libraryOpen) => {
    setLibraryChoice(open);
    if (!open) setSheetFull(false);
    try {
      localStorage.setItem(LIBRARY_KEY, open ? "1" : "0");
    } catch {
    }
  };
  // Remplacement en cours : il s'arrête si l'élément n'est plus choisi.
  useEffect(() => {
    if (replacing && selected !== replacing) setReplacing(null);
    if (caption && selected !== caption) setCaption(null);
  }, [selected, replacing, caption]);

  const resolve = useCallback(
    (src: string) => boardImagePath(id, src, 800) ?? sized(src, 1200),
    [id],
  );

  const thumbResolve = useCallback(
    (src: string) => boardImagePath(id, src, 240) ?? sized(src, 300),
    [id],
  );

  const latest = useRef(boards);
  // La première page composée côté serveur ne fait pas encore partie
  // de la révision enregistrée en base.
  const initialSaved = useMemo(
    () => createdFirstRoom ? mood.boards.filter((b) => b.key !== firstRoom) : mood.boards,
    [createdFirstRoom, mood.boards, firstRoom],
  );
  const saved = useRef({ boards: initialSaved, revision });
  const dirty = useRef(false);
  const inflight = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const sendSave = useCallback(async () => {
    let conflicts = 0;
    while (dirty.current) {
      dirty.current = false;
      setStatus("saving");
      const body = new FormData();
      body.set("intent", "save");
      const sent = latest.current;
      body.set("state", JSON.stringify({ boards: sent }));
      body.set("revision", saved.current.revision);
      try {
        const r = await fetch(`/app/quotes/${id}/moodboard/api`, {
          method: "POST",
          body,
        });
        const json = await r.json().catch(() => ({}));
        if (r.status === 409 && isSaveReply(json) && conflicts++ < 3) {
          const { moodSchema } = await import("../../domain/moodboard-schema");
          const remote = moodSchema.parse(json).boards;
          // La saisie a pu continuer pendant la requête.
          const merged = mergePages(saved.current.boards, latest.current, remote);
          saved.current = { boards: remote, revision: json.revision };
          latest.current = merged.boards;
          setBoards(merged.boards);
          setPage((key) => merged.copies.get(key) ?? key);
          // Un ancien instantané écraserait les modifications de l'autre fenêtre.
          setPast([]);
          setFuture([]);
          if (merged.copies.size)
            toast(tt("Deux versions de la même page ont été conservées sur des pages séparées."));
          else if (merged.restored)
            toast(tt("Une page modifiée dans un autre onglet a été conservée malgré sa suppression."));
          dirty.current = true;
          continue;
        }
        if (!r.ok || !isSaveReply(json) || !json.ok)
          throw new KeyedError(json?.error || "Enregistrement impossible.", json?.vars);
        saved.current = { boards: sent, revision: json.revision };
      } catch (e) {
        dirty.current = true;
        setStatus("error");
        setMessage({
          tone: "error",
          save: true,
          ...shownError(e, "Enregistrement impossible."),
        });
        return;
      }
    }
    setStatus("saved");
    setMessage((m) => (m?.save ? null : m));
  }, [id, toast, tt]);
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    if (dirty.current) {
      inflight.current = sendSave().finally(() => (inflight.current = null));
      await inflight.current;
    }
  }, [sendSave]);
  useEffect(() => {
    const retry = () => { if (dirty.current) void flush(); };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [flush]);
  const scheduleSave = useCallback(
    (next: Board[]) => {
      latest.current = next;
      dirty.current = true;
      setStatus("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 700);
    },
    [flush],
  );
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || inflight.current) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

  const commit = useCallback(
    (next: Board[]) => {
      const previous = latest.current;
      setPast((p) => [...p.slice(-49), previous]);
      setFuture([]);
      setBoards(next);
      scheduleSave(next);
    },
    [scheduleSave],
  );
  const updateBoard = (fn: (b: Board) => Board) => {
    const cur = latest.current;
    const exists = cur.some((b) => b.key === page);
    const next = exists
      ? cur.map((b) => (b.key === page ? fn(b) : b))
      : [...cur, fn(cur.find((b) => b.key === page) || board)];
    commit(next);
  };
  const replaceItem = (next: BoardItem) =>
    updateBoard((b) => ({
      ...b,
      itemsBackToFront: b.itemsBackToFront.map((i) => (i.id === next.id ? next : i)),
    }));
  const updateItem = (itemId: string, patch: Partial<BoardItem>) =>
    updateBoard((b) => ({
      ...b,
      itemsBackToFront: b.itemsBackToFront.map((i) =>
        // SAFETY: le patch d'un élément ne change jamais son kind, donc le type de l'élément.
        i.id === itemId ? ({ ...i, ...patch } as BoardItem) : i,
      ),
    }));

  const undo = () => {
    if (!past.length) return;
    const prev = past[past.length - 1];
    setPast(past.slice(0, -1));
    setFuture((f) => [boards, ...f]);
    setBoards(prev);
    scheduleSave(prev);
    setSelected(null);
    setEditing(null);
  };
  const undoLatest = useRef(undo);
  undoLatest.current = undo;
  // Le message peut rester visible pendant une autre modification. Son bouton
  // annule l'action annoncée sans retirer la saisie plus récente.
  const undoChange = (before: Board[], after: Board[]) => () => {
    if (latest.current === after) undoLatest.current();
    else commit(mergePages(after, before, latest.current).boards);
  };
  const redo = () => {
    if (!future.length) return;
    const next = future[0];
    setFuture(future.slice(1));
    setPast((p) => [...p, boards]);
    setBoards(next);
    scheduleSave(next);
  };

  const measure = useCallback(
    (src: string) =>
      new Promise<number>((done) => {
        const known = ratios.current.get(src);
        if (known) return done(known);
        if (src.startsWith("upload:") || src.startsWith("library:")) {
          const u =
            uploads.find((x) => `upload:${x.id}` === src) ||
            library.find((x) => `library:${x.id}` === src);
          if (u && u.width > 0 && u.height > 0) {
            const r = u.width / u.height;
            ratios.current.set(src, r);
            return done(r);
          }
        }
        const img = new Image();
        img.onload = () => {
          const r =
            img.naturalWidth && img.naturalHeight
              ? img.naturalWidth / img.naturalHeight
              : 1;
          ratios.current.set(src, r);
          done(r);
        };
        img.onerror = () => done(1);
        img.src = resolve(src);
      }),
    [resolve, uploads, library],
  );

  const layoutFor = useCallback(
    async (
      s: BoardSection,
      background = jeton("--couleur-ffffff"),
      current: BoardItem[] = [],
    ) => {
      const pick = layoutPhotos(s);
      const photos = await Promise.all(
        // autoLayout ne dispose que les douze premières photos du devis.
        pick.slice(0, 12).map(async (p) => ({
          src: p.src,
          alt: p.alt,
          ratio: catalogRatio(p) ?? (await measure(p.src)),
        })),
      );
      const title = s.key === WHOLE_PROJECT ? project : s.title,
        subtitle = s.key === WHOLE_PROJECT ? client : project;
      const auto = new Set(pick.map((p) => p.src));
      const extras = current.filter((i) =>
        i.kind === "photo"
          ? !auto.has(i.src)
          : i.kind !== "text" ||
            !(
              (i.style === "title" && i.text === title) ||
              (i.style === "small" && i.text === subtitle)
            ),
      );
      return autoLayout(s.key, title, subtitle, photos, background, extras);
    },
    [measure, project, client],
  );

  const [composing, setComposing] = useState(() => sections.some(
    (s) => s.key !== WHOLE_PROJECT && !mood.boards.some((b) => b.key === s.key),
  ));
  const atOpen = useRef({ sections, boards: mood.boards, createdFirstRoom, layoutFor, scheduleSave });
  useEffect(() => {
    const open = atOpen.current;
    const missing = open.sections.filter(
      (s) =>
        s.key !== WHOLE_PROJECT && !open.boards.some((b) => b.key === s.key),
    );
    if (!missing.length) {
      if (open.createdFirstRoom) open.scheduleSave(open.boards);
      return;
    }
    let alive = true;
    void Promise.all(missing.map((s) => open.layoutFor(s))).then((made) => {
      if (!alive) return;
      setComposing(false);
      setBoards((cur) => {
        const next = [
          ...cur,
          ...made.filter((m) => !cur.some((b) => b.key === m.key)),
        ];
        open.scheduleSave(next);
        return next;
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  const place = (w: number, h: number, at?: { x: number; y: number }) => {
    if (at) return { x: at.x - w / 2, y: at.y - h / 2 };
    return freeSpot(board.itemsBackToFront, w, h);
  };
  const addItem = (made: BoardItem, free = false) => {
    const it = keepInside(made);
    updateBoard((b) => {
      const at = free ? freeSpot(b.itemsBackToFront, it.w, it.h) : null;
      return { ...b, itemsBackToFront: [...b.itemsBackToFront, at ? { ...it, ...at } : it] };
    });
    setSelected(it.id);
    const r = boardRef.current?.getBoundingClientRect();
    if (r && (r.bottom < 120 || r.top > innerHeight - 120))
      // Ajout fait pendant que la planche est hors de l'écran (téléphone).
      toast(section ? tt("Ajouté à la planche « {title} ».", { title: section.title }) : tt("Ajouté à la planche."));
    return it;
  };
  const replaceWith = async (
    itemId: string,
    next: {
      src: string;
      alt?: string;
      name?: string;
      maker?: string;
      reference?: string;
    },
  ) => {
    setReplacing(null);
    const ratio = await measure(next.src);
    updateBoard((b) => ({
      ...b,
      itemsBackToFront: b.itemsBackToFront.map((i) =>
        i.id === itemId && (i.kind === "photo" || i.kind === "material")
          ? replacePhoto(i, { ...next, ratio })
          : i,
      ),
    }));
    setSelected(itemId);
    toast(tt("Photo remplacée, dans le même cadre."));
  };
  const addPhoto = async (
    p: { src: string; alt: string },
    at?: { x: number; y: number },
  ) => {
    if (replacing) return replaceWith(replacing, { src: p.src, alt: p.alt });
    const ratio = await measure(p.src);
    let w = 0.24,
      h = photoHeight(w, ratio);
    if (h > 0.55) {
      h = 0.55;
      w = (h * ratio) / BOARD_RATIO;
    }
    addItem(
      {
        id: newId(),
        kind: "photo",
        src: p.src,
        alt: p.alt,
        ratio,
        w,
        h,
        ...place(w, h, at),
      },
      !at,
    );
  };
  const addText = () => {
    const it = addItem({
      id: newId(),
      kind: "text",
      text: tt("Votre texte"),
      style: "body",
      color: isDark(board.background) ? jeton("--couleur-ffffff") : jeton("--couleur-16181a"),
      align: "left",
      w: 0.3,
      h: 0.08,
      ...place(0.3, 0.08),
    });
    setEditing(it.id);
  };
  const addColor = () =>
    addItem({
      id: newId(),
      kind: "color",
      color: jeton("--couleur-c9b79c"),
      label: "",
      w: 0.08,
      h: 0.08 * BOARD_RATIO,
      ...place(0.08, 0.08 * BOARD_RATIO),
    });

  const addMaterial = async (
    m: { src: string; name: string; maker?: string; reference?: string },
    at?: { x: number; y: number },
    fromLibrary = false,
  ) => {
    if (replacing) {
      const next: Parameters<typeof replaceWith>[1] = { src: m.src, alt: m.name };
      if (fromLibrary) {
        next.name = m.name;
        next.maker = m.maker;
        next.reference = m.reference;
      }
      return replaceWith(replacing, next);
    }
    const ratio = await measure(m.src);
    const w = 0.12,
      h = w * BOARD_RATIO;
    addItem(
      {
        id: newId(),
        kind: "material",
        src: m.src,
        ratio,
        name: m.name,
        maker: m.maker || "",
        reference: m.reference || "",
        w,
        h,
        ...place(w, h, at),
      },
      !at,
    );
  };
  const addFinishRef = useRef<(f: PaletteItem) => void>(() => {});
  const onLibraryAdd = useCallback(
    (f: PaletteItem) => addFinishRef.current(f),
    [],
  );
  const addFinish = (f: PaletteItem, at?: { x: number; y: number }) => {
    if (f.src)
      return void addMaterial(
        {
          src: f.src,
          name: f.name ?? f.alt,
          maker: f.maker,
          reference: f.reference,
        },
        at,
        true,
      );
    if (replacing) return;
    if (f.color)
      addItem({
        id: newId(),
        kind: "color",
        color: f.color,
        label: f.alt,
        w: 0.08,
        h: 0.08 * BOARD_RATIO,
        ...place(0.08, 0.08 * BOARD_RATIO, at),
      });
  };

  const removeSelected = () => {
    if (!selected) return;
    updateBoard((b) => ({
      ...b,
      itemsBackToFront: b.itemsBackToFront.filter((i) => i.id !== selected),
    }));
    setSelected(null);
    setEditing(null);
  };
  addFinishRef.current = (f) => addFinish(f);
  const reorder = (to: "front" | "back") => {
    if (!item) return;
    updateBoard((b) => ({ ...b, itemsBackToFront: restack(b.itemsBackToFront, item.id, to) }));
  };
  const duplicate = () => {
    if (!item) return;
    addItem({ ...item, id: newId(), x: item.x + 0.02, y: item.y + 0.03 });
  };
  const recompose = async () => {
    setConfirmRecompose(false);
    if (!section) return;
    const made = await layoutFor(section, board.background, board.itemsBackToFront);
    const before = latest.current;
    updateBoard((b) => {
      const next: Board = { ...made, key: b.key };
      if (b.room) next.room = b.room;
      return next;
    });
    setSelected(null);
    toast(tt("Planche « {title} » recomposée depuis le devis.", { title: section.title }), undoChange(before, latest.current));
  };
  const cropItem = board.itemsBackToFront.find((i) => i.id === cropping);

  const insertPage = (made: Board) => {
    const cur = latest.current;
    const at = cur.findIndex((b) => b.key === page);
    const next =
      at < 0
        ? [...cur, made]
        : [...cur.slice(0, at + 1), made, ...cur.slice(at + 1)];
    commit(next);
    setPage(made.key);
    setSelected(null);
    setEditing(null);
  };
  const addPage = () =>
    insertPage(blankPage(key, section?.title || "", board.background));
  const copyPage = () => insertPage(duplicatePage(board));
  const deletePage = () => {
    if (pages.length < 2) return;
    const at = pages.findIndex((b) => b.key === page);
    const before = latest.current;
    const rest = before.filter((b) => b.key !== page);
    const next: Board[] =
      page === key
        ? rest.map((b) => {
            if (b.key !== pages[1].key) return b;
            const { room: _room, ...first } = b;
            return { ...first, key };
          })
        : rest;
    commit(next);
    setPage(page === key ? key : pages[Math.max(0, at - 1)].key);
    setSelected(null);
    setEditing(null);
    toast(tt("Page supprimée."), undoChange(before, next));
  };
  useEffect(() => {
    if (overview || boards.some((b) => b.key === page)) return;
    const first = roomPages(boards, key)[0];
    if (first) setPage(first.key);
  }, [boards, page, key, overview]);

  // ——— Glisser dans la planche (souris, doigt, stylet)
  // Pendant le geste, l'élément suit le pointeur par son `transform` (ou sa
  // taille) écrit directement : la planche ne se redessine pas. L'état
  // React ne change qu'au lâcher, une fois.
  const onItemDown = (
    e: ReactPointerEvent,
    it: BoardItem,
    mode: Gesture["mode"],
  ) => {
    if (editing === it.id && mode === "move") return;
    if (e.button !== 0) return;
    e.stopPropagation();
    // Un changement de page peut avoir démonté la cible avant le lâcher.

    if (gesture.current?.el?.isConnected) {
      e.preventDefault();

      return;
    }

    const rect = boardRef.current!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const el = e.currentTarget.closest<HTMLElement>(".mood-item");
    // Rattrapé pendant son retour au bord : il repart d'où il est, sans saut.
    const shown = el ? currentXY(el) : { x: 0, y: 0 };
    if (el && mode === "move" && (shown.x || shown.y)) {
      el.style.transition = "none";
      el.style.transform = `translate3d(${shown.x}px, ${shown.y}px, 0)`;
    }
    gesture.current = {
      pointerId: e.pointerId,
      id: it.id,
      mode,
      startX: e.clientX - (mode === "move" ? shown.x : 0),
      startY: e.clientY - (mode === "move" ? shown.y : 0),
      item: it,
      rect,
      moved: false,
      wasSelected: selected === it.id,
      slop: e.pointerType === "mouse" ? 4 : 8,
      el,
      last: null,
    };
    setSelected(it.id);
    if (editing && editing !== it.id) setEditing(null);
  };
  const onItemMove = (e: ReactPointerEvent) => {
    const g = gesture.current;

    if (!g?.el || g.pointerId !== e.pointerId) return;
    const dx = (e.clientX - g.startX) / g.rect.width,
      dy = (e.clientY - g.startY) / g.rect.height;
    if (
      !g.moved &&
      Math.abs(e.clientX - g.startX) + Math.abs(e.clientY - g.startY) < g.slop
    )
      return;
    g.moved = true;
    if (g.mode === "move") {
      const want = { ...g.item, x: g.item.x + dx, y: g.item.y + dy };
      const kept = keepInside(want);
      // Au-delà du bord, l'élément résiste au lieu de s'arrêter net.
      const x = kept.x + (want.x - kept.x) * ELASTIC,
        y = kept.y + (want.y - kept.y) * ELASTIC;
      g.last = kept;
      g.el.style.transition = "none";
      g.el.style.transform = `translate3d(${(x - g.item.x) * g.rect.width}px, ${(y - g.item.y) * g.rect.height}px, 0)`;
    } else {
      const next = resize(g.item, g.item.w + dx, g.item.h + dy);
      g.last = next;
      g.el.style.width = `${next.w * 100}%`;
      g.el.style.height = `${next.h * 100}%`;
    }
  };

  const cancelDrag = useCallback(() => {
    const g = gesture.current;
    gesture.current = null;
    if (!g?.el) return;
    g.el.style.transition = "";
    g.el.style.transform = "";
    if (g.mode === "resize") {
      g.el.style.width = `${g.item.w * 100}%`;
      g.el.style.height = `${g.item.h * 100}%`;
    }
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) cancelDrag();
    };
    window.addEventListener("blur", cancelDrag);
    window.addEventListener("pagehide", cancelDrag);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("blur", cancelDrag);
      window.removeEventListener("pagehide", cancelDrag);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [cancelDrag]);

  const onItemUp = (e: ReactPointerEvent) => {
    const g = gesture.current;

    if (!g || g.pointerId !== e.pointerId) return;
    if (e.type !== "pointerup") return cancelDrag();
    gesture.current = null;

    const last = g.last;
    if (g.moved && last && g.el) {
      const el = g.el;
      // Ce qu'on voit, en pixels, avant que la place soit enregistrée.
      const shown = currentXY(el);
      const next = latest.current.map((b) =>
        b.key === page
          ? { ...b, itemsBackToFront: b.itemsBackToFront.map((i) => (i.id === last.id ? last : i)) }
          : b,
      );
      flushSync(() => commit(next));
      if (g.mode === "move") {
        // Lâché au-delà du bord : il revient vite à sa place, sans saut.
        const rx = shown.x - (last.x - g.item.x) * g.rect.width,
          ry = shown.y - (last.y - g.item.y) * g.rect.height;
        el.style.transition = "none";
        el.style.transform =
          Math.abs(rx) + Math.abs(ry) > 0.5 ? `translate3d(${rx}px, ${ry}px, 0)` : "";
        if (el.style.transform && !prefersReducedMotion()) {
          void el.offsetWidth;
          el.style.transition = `transform ${SNAP_BACK}`;
          el.style.transform = "";
          afterTransition(el, "transform", 200, () => (el.style.transition = ""));
        } else {
          el.style.transform = "";
          el.style.transition = "";
        }
      }
    } else if (g.el) {
      g.el.style.transform = "";
      g.el.style.transition = "";
    }
    if (!g.moved && g.wasSelected && g.item.kind === "text") setEditing(g.id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // SAFETY: le pointerdown vient d'un élément de la planche.
      const target = e.target as HTMLElement;
      if (overview || e.defaultPrevented || target.closest('[role="menu"], [role="dialog"]')) return;
      const typing = target.closest(
        "input, textarea, select, [contenteditable]",
      );
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (typing || !item || presenting || cropping) return;
      if (e.key === "Escape") {
        if (replacing) setReplacing(null);
        else setSelected(null);
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeSelected();
        return;
      }
      const step = e.shiftKey ? 0.05 : 0.005;
      const moves: ReadonlyMap<string, [number, number]> = new Map(Object.entries({
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step * BOARD_RATIO],
        ArrowDown: [0, step * BOARD_RATIO],
      }));
      const m = moves.get(e.key);
      if (!m) return;
      e.preventDefault();
      const moved = keepInside({ ...item, x: item.x + m[0], y: item.y + m[1] });
      updateItem(item.id, { x: moved.x, y: moved.y });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const boardPoint = (e: React.DragEvent) => {
    const r = boardRef.current!.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
    };
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDropping(false);
    const at = boardPoint(e);
    const material = e.dataTransfer.getData("application/x-mood-material");
    if (material) {
      // SAFETY: ce glisser-déposer est émis par la palette avec un PaletteItem en JSON.
      const f = JSON.parse(material) as PaletteItem;
      addFinish(f, at);
      return;
    }
    const raw = e.dataTransfer.getData("application/x-mood-photo");
    if (raw) {
      void addPhoto(JSON.parse(raw), at);
      return;
    }
    if (e.dataTransfer.files.length) void upload([...e.dataTransfer.files], at);
  };

  async function upload(
    files: File[],
    at?: { x: number; y: number },
    asMaterial = false,
  ) {
    setBusy("upload");
    setMessage(null);
    try {
      const { uploadSchema } = await import("../../domain/moodboard-schema");
      for (const f of files.filter((f) => f.type.startsWith("image/"))) {
        const body = new FormData();
        body.set("intent", "upload");
        body.set("file", await shrink(f));
        const r = await fetch(`/app/quotes/${id}/moodboard/api`, {
          method: "POST",
          body,
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok || !json.upload)
          throw new KeyedError(json.error || "Envoi impossible.", json.vars);
        const u = uploadSchema.parse(json.upload);
        ratios.current.set(`upload:${u.id}`, u.width / u.height);
        setUploads((cur) => [...cur, u]);
        if (asMaterial)
          await addMaterial(
            { src: `upload:${u.id}`, name: u.name.replace(/\.\w+$/, "") },
            at,
          );
        else await addPhoto({ src: `upload:${u.id}`, alt: u.name }, at);
      }
    } catch (e) {
      setMessage({ tone: "error", ...shownError(e, "Envoi impossible.") });
    } finally {
      setBusy(null);
    }
  }
  async function removeUpload(u: Upload) {
    setConfirmDelete(null);
    await flush();
    if (dirty.current) return;
    const body = new FormData();
    body.set("intent", "delete-upload");
    body.set("upload", u.id);
    const r = await fetch(`/app/quotes/${id}/moodboard/api`, {
      method: "POST",
      body,
    }).catch(() => null);
    if (!r?.ok) {
      setMessage({
        tone: "error",
        text: "Suppression impossible. Vérifiez votre réseau, puis réessayez.",
      });
      return;
    }
    const src = `upload:${u.id}`;
    setUploads((cur) => cur.filter((x) => x.id !== u.id));
    const withoutUpload = (current: Board[]) => current.map((b) => ({
      ...b,
      itemsBackToFront: b.itemsBackToFront.filter(
        (i) =>
          !((i.kind === "photo" || i.kind === "material") && i.src === src),
      ),
    }));
    const next = withoutUpload(latest.current);
    saved.current.boards = withoutUpload(saved.current.boards);
    setBoards(next);
    // La suppression retire aussi les occurrences côté serveur. Reprendre
    // la révision confirmée avant de figer une étape, même sans autre geste.
    scheduleSave(next);
    setPast([]);
    setFuture([]);
  }

  async function openJournal() {
    await flush();
    if (!dirty.current) navigate(`/app/quotes/${id}/journal?planche=${encodeURIComponent(page)}`);
  }

  async function download(
    format: "pptx" | "pdf" | "png" | "docx",
    only?: string,
  ) {
    const last = included.at(-1);
    setIncluded([]);
    setBusy(format);
    setMessage(null);
    try {
      await flush();
      if (dirty.current) throw Error("Enregistrez d'abord la planche.");
      const params = new URLSearchParams({ format });
      if (only) params.set("board", only);
      else if (last && format !== "png") params.set("journalThrough", last.id);
      const r = await fetch(`/app/quotes/${id}/moodboard/export?${params}`);
      // Un échec rend `{ error }` ; jamais le texte brut d'une page d'erreur.
      if (!r.ok) {
        if (r.status === 404) throw Error("La planche est vide.");
        const json = await r.json().catch(() => null);
        throw new KeyedError(json?.error || "Export impossible.", json?.vars);
      }
      const blob = await r.blob();
      const name =
        /filename="([^"]+)"/.exec(
          r.headers.get("content-disposition") || "",
        )?.[1] || `mood-board.${format}`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast(tt("{name} est téléchargé.", { name }));
    } catch (e) {
      setMessage({ tone: "error", ...shownError(e, "Export impossible.") });
    } finally {
      setBusy(null);
    }
  }

  const palette: PaletteItem[] = [
    ...(section?.photos || []),
    ...uploads.map((u) => ({
      src: `upload:${u.id}`,
      alt: u.name || "Photo ajoutée",
      tag: "ajout" as const,
    })),
  ];

  const activeTag = palette.some((p) => p.tag === photoTag) ? photoTag : null;
  const visiblePhotos = activeTag ? palette.filter((p) => p.tag === activeTag) : palette;

  const renderItem = (
    it: BoardItem,
    content: ReactNode,
    style: CSSProperties,
  ) => {
    const isSel = it.id === selected;
    const isEditing = it.id === editing && it.kind === "text";
    const box = isEditing
      ? textEditorStyle({ ...style, position: undefined, fontSize: `${TEXT_STYLES[it.style].sizePctOfBoardWidth}cqw` })
      : style;

    return (
      <div
        key={it.id}
        style={box}
        className={`mood-item mood-${it.kind}${isSel ? " selected" : ""}${isEditing ? " editing" : ""}`}
        // Objet posé sur une planche à dessin : sa place et sa taille sont le
        // contenu (exception « essentielle » du critère 2.5.8), d'où un groupe
        // nommé plutôt qu'un bouton. Tab le sélectionne, les flèches le déplacent.
        role="group"
        aria-roledescription="élément de la planche"
        tabIndex={0}
        aria-label={`${
          it.kind === "photo"
            ? `Photo ${it.alt}`
            : it.kind === "text"
              ? `Texte ${it.text}`
              : it.kind === "material"
                ? `Matière ${it.name}`
                : `Couleur ${it.label || it.color}`
        }${isSel ? ", sélectionné" : ""}`}
        onFocus={() => setSelected(it.id)}
        onPointerDown={(e) => onItemDown(e, it, "move")}
        onPointerMove={onItemMove}
        onPointerUp={onItemUp}
        onPointerCancel={onItemUp}
        onLostPointerCapture={onItemUp}
        onDoubleClick={() => it.kind === "text" && setEditing(it.id)}
      >
        {isEditing ? (
          <Textarea
            autoFocus
            className="min-h-0 rounded-none border-0 p-0 leading-(--interligne-1-25) shadow-none"
            aria-label={tt("Texte de la planche")}
            value={it.text}
            maxLength={MAX_BOARD_TEXT}
            onPaste={(e) => {
              const { value, selectionStart, selectionEnd } = e.currentTarget;
              if (value.length - (selectionEnd - selectionStart) + e.clipboardData.getData("text").length > MAX_BOARD_TEXT) {
                e.preventDefault();
                toast(tt("Texte trop long. Collez-le en blocs de {n} caractères maximum.", { n: MAX_BOARD_TEXT }));
              }
            }}
            onChange={(e) => {
              updateItem(it.id, { text: e.target.value });
              if (e.target.value.length === MAX_BOARD_TEXT)
                toast(tt("Limite de {n} caractères atteinte.", { n: MAX_BOARD_TEXT }));
            }}
            onBlur={() => setEditing(null)}
            onKeyDown={(e) =>
              e.key === "Escape" &&
              // SAFETY: l'événement vient de ce textarea.
              (e.currentTarget as HTMLTextAreaElement).blur()
            }
            onFocus={(e) => e.currentTarget.select()}
            style={{
              fontSize: "var(--mbe-edit-size, inherit)",
              background: `var(--mbe-edit-bg, ${isDark(it.color) ? jeton("--couleur-ffffff") : jeton("--couleur-16181a")})`,
              color: `var(--mbe-edit-ink, ${it.color})`,
              textAlign: it.align,
            }}
          />
        ) : (
          content
        )}
        {isSel && !isEditing && (
          <span
            className="mood-handle"
            aria-hidden
            onPointerDown={(e) => onItemDown(e, it, "resize")}
          />
        )}
      </div>
    );
  };

  const saveLabel =
    status === "saving"
      ? tt("Enregistrement…")
      : status === "error"
        ? tt("Non enregistré")
        : tt("Enregistré");
  const preparing =
    !!section && !overview && !boards.some((b) => b.key === page);
  // La première vignette garde sa place pendant le calcul de la disposition.
  const previews = preparing && !pages.length ? [board] : pages;
  const exporting = busy && busy !== "upload";
  const quoteLink = `/app/quotes/${id}`;
  const startReplace = () => {
    if (!item) return;
    setReplacing(item.id);
    setShelf(item.kind === "material" ? "matieres" : "photos");
    toggleLibrary(true);
    requestAnimationFrame(() =>
      libraryRef.current?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      }),
    );
  };
  const slides = useMemo(() => namedBoards(boards, sections), [boards, sections]);
  const nonEmpty = slides.length > 0;
  const presentable = presenting ? slides.map(({ board, title }) => ({
    key: board.key, room: roomOf(board), title, board,
  })) : [];

  const exportItems = (
    <>
      <DropdownMenuLabel>{tt("Tout le projet")}</DropdownMenuLabel>
      <DropdownMenuItem className="flex-col items-start justify-center gap-0"
        disabled={!!busy || !nonEmpty}
        onSelect={() => download("pptx")}
      >
        {tx("PowerPoint{el}", { el: <small className="text-muted-foreground">
          {tt("Pour Canva et Keynote")}
        </small> })}
      </DropdownMenuItem>
      <DropdownMenuItem className="flex-col items-start justify-center gap-0"
        disabled={!!busy || !nonEmpty}
        onSelect={() => download("docx")}
      >
        {tx("Word{el}", { el: <small className="text-muted-foreground">{tt("Une page par planche")}</small> })}
      </DropdownMenuItem>
      <DropdownMenuItem className="flex-col items-start justify-center gap-0"
        disabled={!!busy || !nonEmpty}
        onSelect={() => download("pdf")}
      >
        {tx("PDF{el}", { el: <small className="text-muted-foreground">{tt("Une page par planche")}</small> })}
      </DropdownMenuItem>
      {!overview && (
        <>
          <DropdownMenuLabel>{tt("Page ouverte")}</DropdownMenuLabel>
          <DropdownMenuItem className="flex-col items-start justify-center gap-0"
            disabled={!!busy || !board.itemsBackToFront.length}
            onSelect={() => download("pdf", page)}
          >
            {tx("PDF{el}", { el: <small className="text-muted-foreground">
              {tx("{v1}, une page", { v1: section?.title || tt("Cette planche") })}
            </small> })}
          </DropdownMenuItem>
          <DropdownMenuItem className="flex-col items-start justify-center gap-0"
            disabled={!!busy || !board.itemsBackToFront.length}
            onSelect={() => download("png", page)}
          >
            {tx("Image HD{el}", { el: <small className="text-muted-foreground">{tt("PNG 3840 × 2160, pour Photoshop")}</small> })}
          </DropdownMenuItem>
        </>
      )}
    </>
  );

  const arrange = item && (
    <>
      <DropdownMenuLabel>{tt("Disposition")}</DropdownMenuLabel>
      <DropdownMenuItem onSelect={() => reorder("front")}>{tt("Premier plan")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => reorder("back")}>{tt("Arrière-plan")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={duplicate}>{tt("Dupliquer")}</DropdownMenuItem>
      <DropdownMenuItem
        onSelect={(event) => {
          event.preventDefault();
          replaceItem(stepSize(item, 1 / 1.1));
        }}
      >
        {tt("Réduire")}
      </DropdownMenuItem>
      <DropdownMenuItem
        onSelect={(event) => {
          event.preventDefault();
          replaceItem(stepSize(item, 1.1));
        }}
      >
        {tt("Agrandir")}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => replaceItem(snapToGrid(item))}>
        {tt("Aligner sur la grille")}
      </DropdownMenuItem>
    </>
  );
  const more = (children: ReactNode) => (
    <RowMenu label={tt("Autres actions")}
      offline={(close) => <LocalActions title={tt(item ? "Disposition" : "Fond")} close={close} actions={item ? [
        { label: tt("Premier plan"), run: () => reorder("front") },
        { label: tt("Arrière-plan"), run: () => reorder("back") },
        { label: tt("Dupliquer"), run: duplicate },
        { label: tt("Réduire"), run: () => replaceItem(stepSize(item, 1 / 1.1)) },
        { label: tt("Agrandir"), run: () => replaceItem(stepSize(item, 1.1)) },
        { label: tt("Aligner sur la grille"), run: () => replaceItem(snapToGrid(item)) },
      ] : BACKGROUNDS.map((bg) => ({
        label: bg.label, run: () => updateBoard((b) => withBackground(b, bg.value)), disabled: preparing,
      }))} />}>
      {children}
    </RowMenu>
  );
  const notice = message && (
    <p role="alert" className="mood-message mbe-message error">
      <span>{tt(message.text, message.vars)}</span>
      <span className="mood-message-actions">
        {message.save && (
          <Button variant="link" type="button" onClick={() => {
            setStatus("saving");
            void flush();
          }}>{tt("Réessayer")}</Button>
        )}
        <Button variant="link" type="button" onClick={() => setMessage(null)}>
          {tt(LIBELLES.fermer)}
        </Button>
      </span>
    </p>
  );
  const libraryHint = libraryOpen
    ? tt("Replier la bibliothèque")
    : tt("Ouvrir la bibliothèque");
  const historyButtons = (
    <>
      <TooltipButton
        className="mbe-icon"
        disabled={!past.length}
        onClick={undo}
        hint={tt("Annuler (Ctrl Z)")}
        aria-label={tt("Annuler")}
        aria-keyshortcuts="Control+z Meta+z"
      >
        <Undo2 className="icone-16" aria-hidden="true" />
      </TooltipButton>
      <TooltipButton
        className="mbe-icon"
        disabled={!future.length}
        onClick={redo}
        hint={tt("Rétablir (Ctrl Maj Z)")}
        aria-label={tt("Rétablir")}
        aria-keyshortcuts="Control+Shift+z Meta+Shift+z"
      >
        <Redo2 className="icone-16" aria-hidden="true" />
      </TooltipButton>
    </>
  );

  return (
    <Tabs asChild value={key} onValueChange={openRoom} className="grid gap-0">
    <main
      data-library-pending={libraryChoice === undefined ? "" : undefined}
      suppressHydrationWarning
      className={`mbe${libraryOpen ? (sheetFull ? " mbe-sheet-full" : "") : " mbe-library-closed"}${overview ? " mbe-overview-mode" : ""}`}
    >
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: libraryInit }} />
      <header className="mbe-top">
        <Link
          className="mbe-back"
          to={quoteLink}
          title={tt("Retour au devis {number}", { number })}
        >
          <ChevronIcon />
          <span className="mbe-back-label">{tt("Devis")}</span>
        </Link>
        <div className="mbe-title">
          <h1>{tt("Mood board")}</h1>
          <span
            className="mbe-project"
            title={`${number} · ${project}`}
            data-coupe-admise="téléphone : barre compacte, nom entier dans l'infobulle et le devis"
          >
            {number} · {project}
          </span>
        </div>
        {sections.length > 0 && (
          <>
            <span className="mbe-spacer" />
            <span className={`mbe-status ${status}`} role="status" data-saving={tt("Enregistrement…")}>
              <span>{saveLabel}</span>
            </span>
            {!overview && <span className="mbe-history">{historyButtons}</span>}
            <RowMenu
              className="mbe-export"
              label={tt("Exporter")}
              busy={!!exporting}
              summary={
                <>
                  <ExportIcon />
                  <span className="mbe-label">
                    {exporting ? tt("Préparation…") : tt("Exporter")}
                  </span>
                </>
              }
            >
              {exportItems}
            </RowMenu>
            <button
              type="button"
              className="primary mbe-present"
              disabled={!slides.length}
              onClick={() => {
                setSelected(null);
                setEditing(null);
                setInPresentation(included);
                setIncluded([]);
                setPresenting(true);
              }}
              title={tt("Diaporama plein écran, pour votre client")}
            >
              <PlayIcon />
              <span className="mbe-label">{tt("Diaporama")}</span>
            </button>
            <RowMenu label={tt("Autres actions")} className="mbe-top-menu"
              offline={(close) => <LocalActions title={tt("Autres actions")} close={close} actions={overview ? [] : [
                { label: tt("Annuler"), run: undo, disabled: !past.length },
                { label: tt("Rétablir"), run: redo, disabled: !future.length },
              ]} />}>
              <DropdownMenuItem asChild>
                <Link to={quoteLink}>{tx("Devis {number}", { number })}</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to={quoteLink + "/carnet"}>{tt("Tableaux blancs du projet")}</Link>
              </DropdownMenuItem>
              {!overview && <DropdownMenuGroup className="mbe-top-menu-history">
                <DropdownMenuItem disabled={!past.length} onSelect={undo}>{tt("Annuler")}</DropdownMenuItem>
                <DropdownMenuItem disabled={!future.length} onSelect={redo}>{tt("Rétablir")}</DropdownMenuItem>
              </DropdownMenuGroup>}
              <DropdownMenuSeparator />
              {exportItems}
            </RowMenu>
          </>
        )}
      </header>

      {sections.length > 0 && (
        <nav className="mbe-rooms" aria-label={tt("Pièces")}>
          <RowMenu
            label={tt("Pièce : {title}", { title: section?.title || "" })}
            className="mbe-room-menu"
            offline={(close) => <LocalActions title={tt("Pièces")} close={close} actions={sections.map((s) => ({
              label: s.title, run: () => openRoom(s.key), disabled: key === s.key,
            }))} />}
            summary={
              <>
                <span
                  className="mbe-room-current"
                  data-coupe-admise="En paysage compact, nom entier dans le menu des pièces et son infobulle"
                >
                  {section?.title}
                </span>
                <ChevronIcon down />
              </>
            }
          >
            <DropdownMenuRadioGroup value={key} onValueChange={openRoom}>
              {sections.map((s) => (
                <DropdownMenuRadioItem key={s.key} value={s.key}>{s.title}</DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </RowMenu>
          <TabsList className="w-full justify-start" aria-label={tt("Planches")}>
            {sections.map((s) => (
              <TabsTrigger
                key={s.key}
                value={s.key}
                className="flex-none px-3 text-center whitespace-normal"
                title={s.title}
              >
                {s.title}
              </TabsTrigger>
            ))}
          </TabsList>
          <span className="mbe-journal-actions">
            {journal.length > 0 && (
              <>
                <span id="journal-scope" className="sr-only">
                  {tt("Pour le prochain diaporama ou export complet uniquement.")}
                </span>
                <Hint hint={tt("Pour le prochain diaporama ou export complet uniquement.")}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <Checkbox checked={included.length > 0} disabled={!!busy} aria-describedby="journal-scope"
                      onCheckedChange={(checked) => {
                        setIncluded(checked === true ? journal : []);
                        if (checked === true) toast(tt("Le prochain diaporama ou export complet inclura les étapes, dates et modifications."));
                      }} />
                    {tt("Inclure le journal")}
                  </label>
                </Hint>
              </>
            )}
            <Button className="mbe-journal-open" type="button" variant="ghost"
              aria-label={tt("Journal du projet")} title={tt("Journal du projet")}
              disabled={!!busy || composing} onClick={() => void openJournal()}>
              <BookOpen aria-hidden="true" />
              <span>{tt("Journal du projet")}</span>
            </Button>
          </span>
        </nav>
      )}

      {sections.length === 0 ? (
        <section className="empty-state mood-empty">
          <h2>{tt("Aucun produit dans ce devis")}</h2>
          <p>
            {tt("Ajoutez des produits au devis : chaque pièce aura sa planche.")}
          </p>
          <Button type="button" variant="secondary" onClick={() => void openJournal()}>
            {tt("Journal du projet")}
          </Button>
          <Link className="button primary" to={quoteLink}>
            {tt("Ouvrir le devis")}
          </Link>
        </section>
      ) : overview ? (
        <ProjectOverview
          notice={notice}
          rooms={sections.filter((s) => s.key !== WHOLE_PROJECT)}
          boards={boards}
          resolve={thumbResolve}
          onOpen={openRoom}
        />
      ) : (
        <TabsContent value={key} className="mbe-body" aria-label={section?.title}>
          <section
            className="mbe-stage"
            aria-label={tt("Planche {v1}", { v1: section?.title || "" })}
          >
            <div
              className="mbe-toolbar"
              role="toolbar"
              aria-label={tt("Mise en forme")}
              onMouseDown={(e) => {
                // Quand le clavier se ferme, la barre change de hauteur.
                // Laisser le bouton recevoir son clic avant de quitter le champ.
                if (editing && e.target instanceof Element && e.target.closest("button")) e.preventDefault();
              }}
            >
              <div className="mbe-tools" key={toolsKind}>
                {!item && (
                  <>
                    <Button variant="secondary"
                      type="button"
                      onClick={addText}
                      disabled={preparing}
                    >
                      <PlusIcon /> {" "}{tt("Texte")}
                    </Button>
                    <Button variant="secondary"
                      type="button"
                      onClick={addColor}
                      disabled={preparing}
                    >
                      <PlusIcon /> {" "}{tt("Couleur")}
                    </Button>
                    <Button variant="secondary"
                      type="button"
                      disabled={busy === "upload" || preparing}
                      onClick={() => fileInput.current?.click()}
                    >
                      <PlusIcon /> {busy === "upload" ? tt("Envoi…") : tt("Photo")}
                    </Button>
                    <span className="mood-sep mbe-wide" aria-hidden="true" />
                    <div className="mbe-wide mbe-inline">
                      <span className="mood-label" id="mood-bg-label">
                        {tt("Fond")}
                      </span>
                      <ToggleGroup
                        type="single"
                        aria-labelledby="mood-bg-label"
                        disabled={preparing}
                        spacing={1}
                        value={board.background}
                        onValueChange={(next) => {
                          if (next) updateBoard((b) => withBackground(b, next));
                        }}
                      >
                        {BACKGROUNDS.map((bg) => (
                          <ToggleGroupItem
                            key={bg.value}
                            value={bg.value}
                            className="mood-swatch size-9 p-0"
                            aria-label={tt("Fond {label}", { label: bg.label })}
                            title={bg.label}
                          >
                            <span style={{ background: bg.value }} />
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </div>
                    {more(
                      <>
                        <DropdownMenuRadioGroup value={board.background} className="mbe-narrow">
                          <DropdownMenuLabel>{tt("Fond")}</DropdownMenuLabel>
                          {BACKGROUNDS.map((bg) => (
                            <DropdownMenuRadioItem
                              key={bg.value}
                              value={bg.value}
                              disabled={preparing}
                              onSelect={() => updateBoard((b) => withBackground(b, bg.value))}
                            >
                              <span className="mbe-dot" style={{ background: bg.value }} aria-hidden="true" />
                              {bg.label}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                        <DropdownMenuItem asChild>
                <Link to={quoteLink + "/carnet"}>{tt("Tableaux blancs du projet")}</Link>
              </DropdownMenuItem>
              <DropdownMenuLabel>{tt("Planche")}</DropdownMenuLabel>
                        <DropdownMenuItem
                          className="flex-col items-start justify-center gap-0"
                          disabled={preparing}
                          onSelect={() => setConfirmRecompose(true)}
                        >
                          {tx("Recomposer depuis le devis…{el}", { el: <small className="text-muted-foreground">
                            {tt("Photos en grille")}
                          </small> })}
                        </DropdownMenuItem>
                      </>,
                    )}
                  </>
                )}
                {(item?.kind === "photo" || item?.kind === "material") && (
                  <>
                    <Button
                      variant="secondary"
                      type="button"
                      className="mbe-image-action"
                      aria-label={tt("Recadrer")}
                      title={tt("Recadrer")}
                      aria-busy={(cropping === item.id && !CropDialog) || undefined}
                      onPointerEnter={() => warm(loadCrop)}
                      onFocus={() => warm(loadCrop)}
                      onClick={() => setCropping(item.id)}
                    >
                      <CropIcon /> <span className="mbe-label">{tt("Recadrer")}</span>
                    </Button>
                    <Toggle
                      className="mbe-image-action"
                      aria-label={tt("Remplacer")}
                      title={tt("Remplacer")}
                      pressed={replacing === item.id}
                      onPressedChange={(pressed) => pressed ? startReplace() : setReplacing(null)}
                    >
                      <SwapIcon /> <span className="mbe-label">{tt("Remplacer")}</span>
                    </Toggle>
                  </>
                )}
                {item?.kind === "material" && (
                  MaterialCaption ? (
                    <MaterialCaption
                      item={item}
                      updateItem={updateItem}
                      open={captionOpen}
                      onOpenChange={(open) => setCaption(open ? item.id : null)}
                    />
                  ) : (
                    <Button type="button" variant="secondary" className="px-1.5"
                      aria-haspopup="dialog" aria-expanded={false} aria-busy={captionOpen || undefined}
                      onPointerEnter={() => warm(loadCaption)}
                      onFocus={() => warm(loadCaption)}
                      onClick={() => setCaption(item.id)}
                    >
                      {tt("Légende")}
                    </Button>
                  )
                )}
                {item?.kind === "text" && (
                  <>
                    <Button variant="secondary" type="button" className="mbe-text-edit" aria-label={tt("Modifier")} title={tt("Modifier")} onClick={() => setEditing(item.id)}>
                      <Pencil aria-hidden="true" />
                      <span>{tt("Modifier")}</span>
                    </Button>
                    <NativeSelect
                      className="pr-7"
                      aria-label={tt("Style du texte")}
                      value={item.style}
                      onChange={(e) => {
                        const style = e.target.value;
                        if (isKeyOf(TEXT_STYLES, style)) updateItem(item.id, { style });
                      }}
                    >
                      {Object.entries(TEXT_STYLES).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </NativeSelect>
                    <ToggleGroup
                      type="single"
                      className="mbe-wide"
                      aria-label={tt("Alignement")}
                      spacing={1}
                      value={item.align}
                      onValueChange={(next) => {
                        const align = ALIGNS.find((a) => a.value === next);
                        if (align) updateItem(item.id, { align: align.value });
                      }}
                    >
                      {ALIGNS.map((a) => (
                        <ToggleGroupItem
                          key={a.value}
                          value={a.value}
                          className="size-9 p-0"
                          aria-label={a.label}
                          title={a.label}
                        >
                          <AlignIcon align={a.value} />
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                    <ToggleGroup
                      type="single"
                      className="mbe-wide"
                      aria-label={tt("Couleur du texte")}
                      spacing={1}
                      value={item.color}
                      onValueChange={(next) => {
                        if (next) updateItem(item.id, { color: next });
                      }}
                    >
                      {INKS.map((c) => (
                        <ToggleGroupItem
                          key={c}
                          value={c}
                          className="mood-swatch size-9 p-0"
                          aria-label={tt("Texte {v1}", { v1: inkName(c) })}
                          title={inkName(c)}
                        >
                          <span style={{ background: c }} />
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </>
                )}
                {item?.kind === "color" && (
                  <>
                    <label
                      className="mood-color-field mbe-color-field"
                      title={tt("Teinte")}
                    >
                      <span className="mbe-sr">{tt("Teinte")}</span>
                      <span
                        className="mbe-color-chip"
                        style={{ background: item.color }}
                        aria-hidden="true"
                      />
                      <input
                        type="color"
                        value={item.color}
                        onChange={(e) =>
                          updateItem(item.id, { color: e.target.value })
                        }
                      />
                    </label>
                    <Input
                      type="text"
                      className="mood-color-name"
                      aria-label={tt("Nom de la couleur")}
                      placeholder={tt("Nom (ex. chêne fumé)")}
                      maxLength={80}
                      value={item.label}
                      onChange={(e) =>
                        updateItem(item.id, { label: e.target.value })
                      }
                    />
                  </>
                )}
                {item &&
                  more(
                    <>
                      {item.kind === "text" && (
                        <>
                          <DropdownMenuRadioGroup className="mbe-narrow mbe-format" value={item.align}>
                            <DropdownMenuLabel>{tt("Alignement")}</DropdownMenuLabel>
                            {ALIGNS.map((a) => (
                              <DropdownMenuRadioItem
                                key={a.value}
                                value={a.value}
                                aria-label={a.label}
                                title={a.label}
                                textValue={a.label}
                                className="min-w-11 justify-center px-0 data-[state=checked]:bg-accent [&>span:first-child]:hidden"
                                onSelect={() => updateItem(item.id, { align: a.value })}
                              >
                                <AlignIcon align={a.value} />
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuRadioGroup>
                          <DropdownMenuRadioGroup className="mbe-narrow mbe-format" value={item.color}>
                            <DropdownMenuLabel>{tt("Couleur du texte")}</DropdownMenuLabel>
                            {INKS.map((c) => (
                              <DropdownMenuRadioItem
                                key={c}
                                value={c}
                                aria-label={tt("Texte {v1}", { v1: inkName(c) })}
                                title={tt("Texte {v1}", { v1: inkName(c) })}
                                textValue={inkName(c)}
                                className="min-w-11 justify-center px-0 data-[state=checked]:bg-accent [&>span:first-child]:hidden"
                                onSelect={() => updateItem(item.id, { color: c })}
                              >
                                <span className="mbe-dot" style={{ background: c }} aria-hidden="true" />
                              </DropdownMenuRadioItem>
                            ))}
                          </DropdownMenuRadioGroup>
                        </>
                      )}
                      {arrange}
                    </>,
                  )}
              </div>
              <span className="mbe-toolbar-end">
                {item && (
                  <Button
                    variant="secondary"
                    size="icon"
                    className="mbe-done"
                    aria-label={tt("Terminer la sélection")}
                    title={tt("Terminer la sélection")}
                    onClick={() => {
                      setSelected(null);
                      setEditing(null);
                    }}
                  >
                    <Check aria-hidden="true" />
                  </Button>
                )}
                {item && (
                  <button
                    type="button"
                    className="mbe-remove"
                    onClick={removeSelected}
                    title={tt("Retirer de la planche (Suppr)")}
                  >
                    <Trash2 className="icone-16" aria-hidden="true" />
                    <span className="mbe-label">{tt("Retirer")}</span>
                  </button>
                )}
              </span>
            </div>

            {replacing && (
              <p className="mbe-replace" role="status">
                <span>
                  {tt("Choisissez une photo de la bibliothèque, ou")}{" "}
                  <Button variant="link"
                    type="button"
                    onClick={() => fileInput.current?.click()}
                  >
                    {tt("importez-en une")}
                  </Button>
                  .
                </span>
                <Button variant="link"
                  type="button"
                  onClick={() => setReplacing(null)}
                >
                  {tt("Annuler")}
                </Button>
              </p>
            )}
            {notice}

            <div
              className="mbe-canvas-area"
              onPointerDown={(e) => {
                if (gesture.current?.el?.isConnected) return;
                if (e.target instanceof Element && e.target.closest(".mood-item, .mbe-pages")) return;
                setSelected(null);
                setEditing(null);
              }}
            >
              <div
                ref={boardRef}
                className={`mood-board mbe-board${dropping ? " drop-over" : ""}`}
                aria-busy={preparing || undefined}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  setDropping(true);
                }}
                onDragLeave={() => setDropping(false)}
                onDrop={onDrop}
              >
                <BoardView board={board} resolve={resolve} renderItem={renderItem} />
                {preparing ? (
                  <div className="mood-board-state" role="status">
                    <span className="mood-spinner" aria-hidden="true" />
                    {tt("Mise en page de la planche…")}
                  </div>
                ) : (
                  !board.itemsBackToFront.length && (
                    <div className="mood-board-state">
                      <span>
                        {tt("Planche vide.")}
                      </span>
                    </div>
                  )
                )}
              </div>
              <div
                className="mbe-pages"
                role="group"
                aria-label={tt("Pages de {v1}", { v1: section?.title || "la pièce" })}
              >
                <ol>
                  {previews.map((b, n) => (
                    <li key={b.key}>
                      <button
                        type="button"
                        className={`mbe-page${b.key === page ? " active" : ""}`}
                        data-apercu=""
                        disabled={preparing && b.key === page}
                        aria-current={b.key === page ? "page" : undefined}
                        title={tt("Page {v1}", { v1: n + 1 })}
                        onClick={() => {
                          setPage(b.key);
                          setSelected(null);
                          setEditing(null);
                        }}
                      >
                        <BoardView
                          board={b}
                          resolve={thumbResolve}
                          className="mbe-page-thumb"
                          decorative
                        />
                        {/* Nom tiré du contenu, pas d'aria-label : les textes de
                            la vignette se voient mais ne sont pas son nom. */}
                        <span className="visually-hidden">{tt("Page {v1}", { v1: n + 1 })}</span>
                        <span className="mbe-page-number" aria-hidden="true">{n + 1}</span>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      className="mbe-page-add"
                      onClick={addPage}
                      disabled={preparing}
                      title={tt("Ajouter une page à cette pièce")}
                    >
                      <PlusIcon /> <span>{tt("Page")}</span>
                    </button>
                  </li>
                </ol>
                <RowMenu label={tt("Actions de la page")}
                  offline={(close) => <LocalActions title={tt("Actions de la page")} close={close} actions={[
                    { label: tt("Dupliquer la page"), run: copyPage, disabled: preparing },
                    { label: tt("Nouvelle page vide"), run: addPage, disabled: preparing },
                    { label: tt("Supprimer la page"), run: deletePage, disabled: pages.length < 2 },
                  ]} />}>
                  <DropdownMenuLabel>
                    {tx("Page {v1}", { v1: Math.max(1, pages.findIndex((b) => b.key === page) + 1) })}
                  </DropdownMenuLabel>
                  <DropdownMenuItem onSelect={copyPage} disabled={preparing}>
                    {tt("Dupliquer la page")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={addPage} disabled={preparing}>
                    {tt("Nouvelle page vide")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    className="flex-col items-start justify-center gap-0"
                    onSelect={deletePage}
                    disabled={pages.length < 2}
                  >
                    {tx("Supprimer la page{v1}", { v1: pages.length < 2 && (
                      <small>{tt("Une pièce garde au moins une page")}</small>
                    ) })}
                  </DropdownMenuItem>
                </RowMenu>
              </div>
              {!hintSeen && (
                <p className="mbe-hint" role="note">
                  <span className="hint-fine">
                    {tt("Glissez pour déplacer, tirez le coin pour la taille, double-cliquez un texte pour l’écrire.")}
                  </span>
                  <span className="hint-coarse">
                    {tt("Touchez pour choisir, glissez pour déplacer, retouchez un texte pour l’écrire.")}
                  </span>
                  <button type="button" className="mbe-hint-close" onClick={closeHint}>
                    {tt("Compris")}
                  </button>
                </p>
              )}
            </div>
          </section>

          <Tabs
            asChild
            className="grid gap-0"
            value={shelf}
            onValueChange={(next) => {
              if (next === "photos" || next === "matieres") {
                setShelf(next);
                toggleLibrary(true);
              }
            }}
          >
          <aside
            id="mbe-library"
            ref={libraryRef}
            className={`mbe-library${replacing ? " replacing" : ""}`}
            data-no-steady=""
            aria-label={tt("Bibliothèque")}
          >
            <div className="mbe-library-head">
              <TabsList
                className="flex-1"
                aria-label={tt("Contenu de la bibliothèque")}
                onClick={() => toggleLibrary(true)}
              >
                <TabsTrigger value="photos">{tt("Photos")}</TabsTrigger>
                <TabsTrigger
                  value="matieres"
                  onPointerEnter={() => warm(loadMaterials)}
                  onFocus={() => warm(loadMaterials)}
                >
                  {tt("Matières")}
                </TabsTrigger>
              </TabsList>
              <button
                type="button"
                className="mbe-icon mbe-sheet-size"
                onClick={() => {
                  setSheetFull(!sheetFull);
                  toggleLibrary(true);
                }}
                title={sheetFull ? tt("Bibliothèque à mi-hauteur") : tt("Bibliothèque en plein écran")}
                aria-label={sheetFull ? tt("Bibliothèque à mi-hauteur") : tt("Bibliothèque en plein écran")}
              >
                <SheetIcon full={sheetFull} />
              </button>
              <button
                type="button"
                className="mbe-icon mbe-library-close"
                onClick={() => toggleLibrary()}
                aria-expanded={libraryOpen}
                aria-controls="mbe-library-content"
                title={
                  libraryOpen
                    ? tt("Replier la bibliothèque")
                    : tt("Déplier la bibliothèque")
                }
              >
                <ChevronIcon />
              </button>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              style={{ display: "none" }}
              aria-label={tt("Photos à ajouter")}
              onChange={(e) => {
                const files = [...(e.target.files || [])];
                e.target.value = "";
                if (files.length)
                  void upload(replacing ? files.slice(0, 1) : files);
              }}
            />
            <div className="mbe-library-content" id="mbe-library-content">
              <TabsContent value="photos" className="grid gap-3 data-[state=inactive]:hidden">
                  <button
                    type="button"
                    className="mood-add-photo mbe-import"
                    disabled={busy === "upload" || preparing}
                    onClick={() => fileInput.current?.click()}
                  >
                    {busy === "upload"
                      ? tt("Envoi en cours…")
                      : tt("Importer des photos")}
                  </button>
                  {activeTag && (
                    <Button variant="link" type="button" onClick={() => setPhotoTag(null)}>
                      {tt(TAGS[activeTag])} · {visiblePhotos.length} ×
                    </Button>
                  )}
                  {palette.length > 0 ? (
                    <ul className="mood-photos">
                      {visiblePhotos.map((p) => {
                        const u =
                          p.tag === "ajout"
                            ? uploads.find((x) => `upload:${x.id}` === p.src)
                            : null;
                        return (
                          <li key={p.src}>
                            <button
                              type="button"
                              className="mood-photo"
                              draggable
                              disabled={preparing}
                              onDragStart={(e) => {
                                e.dataTransfer.setData(
                                  "application/x-mood-photo",
                                  JSON.stringify({ src: p.src, alt: p.alt }),
                                );
                                e.dataTransfer.effectAllowed = "copy";
                              }}
                              onClick={() => void addPhoto(p)}
                              title={`${replacing ? "Remplacer par" : "Ajouter à la planche"} : ${p.alt || "photo"}`}
                            >
                              <img
                                src={thumbResolve(p.src)}
                                alt=""
                                loading="lazy"
                              />
                              <span className="mood-photo-name">
                                {p.alt || tt("Photo")}
                              </span>
                            </button>
                            <button type="button" className={`mood-tag tag-${p.tag}`}
                              aria-pressed={activeTag === p.tag}
                              onClick={() => setPhotoTag(activeTag === p.tag ? null : p.tag)}>
                              {tt(TAGS[p.tag])}
                            </button>
                            {u &&
                              (confirmDelete === u.id ? (
                                <span
                                  className="mood-remove-confirm"
                                  role="group"
                                  aria-label={tt("Supprimer la photo {name} ?", { name: u.name })}
                                  onKeyDown={(e) => {
                                    if (e.key !== "Escape") return;
                                    e.stopPropagation();
                                    setConfirmDelete(null);
                                  }}
                                >
                                  <Button variant="destructive"
                                    type="button"
                                    onClick={() => void removeUpload(u)}
                                  >
                                    {tt("Supprimer")}
                                  </Button>
                                  <Button variant="secondary"
                                    type="button"
                                    autoFocus
                                    onClick={() => setConfirmDelete(null)}
                                  >
                                    {tt("Garder")}
                                  </Button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="mood-remove"
                                  aria-label={tt("Supprimer la photo {name}", { name: u.name })}
                                  title={tt("Supprimer cette photo")}
                                  onClick={() => setConfirmDelete(u.id)}
                                >
                                  <span aria-hidden="true">×</span>
                                </button>
                              ))}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mood-palette-empty">
                      {tt("Aucune photo. Importez les vôtres : JPEG, PNG ou WebP.")}
                    </p>
                  )}
              </TabsContent>
              <TabsContent value="matieres" className="mood-materials data-[state=inactive]:hidden">
                  <button
                    type="button"
                    className="mood-add-photo mbe-import"
                    disabled={busy === "upload" || preparing}
                    onClick={() => materialInput.current?.click()}
                  >
                    {busy === "upload"
                      ? tt("Envoi en cours…")
                      : tt("Photographier un échantillon")}
                  </button>
                  <input
                    ref={materialInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    style={{ display: "none" }}
                    aria-label={tt("Photos d'échantillons à ajouter")}
                    onChange={(e) => {
                      const files = [...(e.target.files || [])];
                      e.target.value = "";
                      if (files.length)
                        void upload(
                          replacing ? files.slice(0, 1) : files,
                          undefined,
                          true,
                        );
                    }}
                  />
                  {Materials ? (
                    <Materials
                      finishes={section?.finishes || []}
                      uploads={uploads}
                      library={library}
                      libraryTotals={libraryAll ? undefined : libraryTotals}
                      loadLibrary={loadLibrary}
                      libraryQuery={libraryQuery}
                      setLibraryQuery={setLibraryQuery}
                      onLibraryAdd={onLibraryAdd}
                      addMaterial={addMaterial}
                      resolve={resolve}
                      preparing={preparing}
                    />
                  ) : <span role="status">{tt("Chargement…")}</span>}
              </TabsContent>
            </div>
          </aside>
          </Tabs>
          {sections.length > 0 && !overview && (
            <Hint hint={libraryHint}>
              <button
                type="button"
                className="mbe-library-edge"
                data-no-steady=""
                aria-controls="mbe-library"
                aria-expanded={libraryOpen}
                aria-label={libraryHint}
                onClick={() => toggleLibrary()}
              >
                <ChevronIcon />
              </button>
            </Hint>
          )}
        </TabsContent>
      )}
      {opening && <span className="sr-only" role="status">{tt("Chargement…")}</span>}
      {Modal && confirmRecompose && section && (
        <Modal
          title={tt("Recomposer depuis le devis")}
          onClose={() => setConfirmRecompose(false)}
        >
          <div className="mbe-confirm">
            <p>
              {tx("La planche « {title} » est refaite d’après le devis : photos en grille, titre en haut à gauche.", { title: section.title })}
            </p>
            <p>
              {tt("Vos textes, matières et photos importées restent, rangés autour. « Annuler » remet la planche actuelle.")}
            </p>
            <div className="mbe-confirm-actions">
              <Button variant="secondary"
                type="button"
                autoFocus
                onClick={() => setConfirmRecompose(false)}
              >
                {tt("Garder ma planche")}
              </Button>
              <Button
                type="button"
                onClick={() => void recompose()}
              >
                {tt("Recomposer")}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {CropDialog && cropItem &&
        (cropItem.kind === "photo" || cropItem.kind === "material") && (
          <CropDialog
            src={
              cropItem.src.startsWith("https://cdn.shopify.com/")
                ? sized(cropItem.src, 1600)
                : resolve(cropItem.src)
            }
            source={sourceRatio(cropItem)}
            crop={cropItem.crop}
            frame={
              cropItem.kind === "material" ? frameRatio(cropItem) : undefined
            }
            onClose={() => setCropping(null)}
            onApply={(c: Crop) => {
              setCropping(null);
              replaceItem(applyCrop(cropItem, c));
            }}
          />
        )}
      {Presenter && presenting && (
        <Presenter
          slides={presentable}
          journal={inPresentation}
          start={Math.max(
            0,
            presentable.findIndex((s) => s.key === page),
          )}
          resolve={resolve}
          onClose={(last?: string) => {
            setPresenting(false);
            const slide = presentable.find((s) => s.key === last);
            if (slide) openRoom(slide.room, slide.key);
          }}
        />
      )}
    </main>
    </Tabs>
  );
}

function ProjectOverview({
  notice,
  rooms,
  boards,
  resolve,
  onOpen,
}: {
  notice: ReactNode;
  rooms: BoardSection[];
  boards: Board[];
  resolve: (src: string) => string;
  onOpen: (room: string, page: string) => void;
}) {
  const { tx } = useT();
  return (
    <TabsContent value={WHOLE_PROJECT} className="mbe-overview">
      {notice}
      {rooms.map((r) => {
        const list = roomPages(boards, r.key);
        return (
          <section
            key={r.key}
            className="mbe-overview-room"
            aria-label={r.title}
          >
            <h2>
              {r.title}
              <span className="muted">
                {(list.length > 1 ? tx("{length} pages", { length: list.length }) : tx("{length} page", { length: list.length }))}
              </span>
            </h2>
            <ul>
              {list.map((b, n) => (
                <li key={b.key}>
                  <button
                    type="button"
                    className="mbe-overview-page"
                    onClick={() => onOpen(r.key, b.key)}
                  >
                    <span className="visually-hidden">{r.title}, </span>
                    <BoardView
                      board={b}
                      resolve={resolve}
                      className="mbe-page-thumb"
                      decorative
                    />
                    <span>{tx("Page {v1}", { v1: n + 1 })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </TabsContent>
  );
}

function Icon({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}
const ChevronIcon = ({ down }: { down?: boolean }) => (
  <Icon>
    <path d={down ? "M4 6.5 8 10.5 12 6.5" : "M10 3.5 5.5 8l4.5 4.5"} />
  </Icon>
);
const SheetIcon = ({ full }: { full: boolean }) => (
  <Icon>
    <path d={full ? "M3 9.5h10M3 13h10M5.5 5.5 8 8l2.5-2.5" : "M3 3h10M3 6.5h10M5.5 12 8 9.5l2.5 2.5"} />
  </Icon>
);
const PlusIcon = () => (
  <Icon size={14}>
    <path d="M8 3v10M3 8h10" />
  </Icon>
);
const PlayIcon = () => (
  <svg className="icone-14"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M4.5 2.8v10.4L13 8z" fill="currentColor" />
  </svg>
);
const ExportIcon = () => (
  <Icon>
    <path d="M8 10V2.5M5 5.5l3-3 3 3M3 9.5v3.5h10V9.5" />
  </Icon>
);
const CropIcon = () => (
  <Icon size={14}>
    <path d="M4 1.5V12h10.5M1.5 4H12v10.5" />
  </Icon>
);
const SwapIcon = () => (
  <Icon size={14}>
    <path d="M2.5 5.5h10l-2.5-2.5M13.5 10.5h-10L6 13" />
  </Icon>
);
