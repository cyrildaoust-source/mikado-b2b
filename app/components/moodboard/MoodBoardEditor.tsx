import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { BoardView } from "./BoardView";
import { Modal } from "../quote/Modal";
import { CropDialog } from "./CropDialog";
import { Presenter } from "./Presenter";
import { SORTIE_MS } from "../useAutoDismiss";
import { TEXTURE_GROUPS, textureUrl } from "../../domain/materials";
import {
  LIBRARY_SHOWN,
  fromLibraryRow,
  groupLibrary,
  libraryLabel,
  matchLibrary,
  type LibraryEntry,
  type LibraryRow,
} from "../../domain/library";
import {
  BACKGROUNDS,
  BOARD_RATIO,
  TEXT_STYLES,
  WHOLE_PROJECT,
  applyCrop,
  autoLayout,
  blankPage,
  duplicatePage,
  projectPages,
  roomOf,
  roomPages,
  frameRatio,
  isDark,
  replacePhoto,
  sourceRatio,
  keepInside,
  freeSpot,
  newId,
  photoHeight,
  resize,
  snapToGrid,
  stepSize,
  sized,
  type Board,
  type BoardItem,
  type BoardSection,
  type Crop,
  type MoodState,
  type PaletteItem,
  type TextStyle,
} from "../../domain/moodboard";
import { useT } from "../../i18n/react";
import {
  ELASTIC,
  FLICK,
  afterTransition,
  currentXY,
  SNAP_BACK,
  prefersReducedMotion,
  rubberBand,
  velocityTracker,
} from "../gestures";

type Upload = { id: string; name: string; width: number; height: number };
type Props = {
  id: number;
  number: string;
  project: string;
  client: string;
  sections: BoardSection[];
  mood: MoodState;
  uploads: Upload[];
  /** Bibliothèque de matières de Mikado Deco (tissus en magasin). */
  /** Début de la bibliothèque (premières matières de chaque éditeur) et matières déjà posées. */
  library?: LibraryEntry[];
  /** Nombre de matières par éditeur, toute la bibliothèque comprise. */
  libraryTotals?: Record<string, number>;
};
type Gesture = {
  id: string;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  item: BoardItem;
  rect: DOMRect;
  moved: boolean;
  wasSelected: boolean;
  snapshot: Board[];
  /** Seuil avant de déplacer : 8 px au doigt, 4 à la souris. */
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
const INKS = ["#16181a", "#5f5d58", "#8a6a3d", "#ffffff"];
const INK_NAMES: Record<string, string> = {
  "#16181a": "noir",
  "#5f5d58": "gris",
  "#8a6a3d": "laiton",
  "#ffffff": "blanc",
};
const ALIGNS = [
  { value: "left", label: "Aligner à gauche" },
  { value: "center", label: "Centrer" },
  { value: "right", label: "Aligner à droite" },
] as const;

/** Petites icônes au trait, à la couleur du texte. */
function AlignIcon({ align }: { align: "left" | "center" | "right" }) {
  const widths = [14, 9, 14, 7];
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      {widths.map((w, n) => {
        const x =
          align === "left" ? 1 : align === "right" ? 15 - w : (16 - w) / 2;
        return (
          <rect
            key={n}
            x={x}
            y={2 + n * 3.4}
            width={w}
            height="1.4"
            rx="0.7"
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}
function HistoryIcon({ redo }: { redo?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      style={redo ? { transform: "scaleX(-1)" } : undefined}
    >
      <path
        d="M5.5 3 2.5 6l3 3M2.8 6H10a3.5 3.5 0 0 1 0 7H6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function TrashIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.6 8.5h6.8l.6-8.5M6.7 7v3.5M9.3 7v3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
const MAX_SIDE = 2000;

/** Message d'erreur lisible : une coupure réseau ne s'affiche pas en anglais. */
function errorText(e: unknown, fallback: string) {
  if (e instanceof TypeError)
    return "Connexion interrompue. Vérifiez votre réseau, puis réessayez.";
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Nouveau fond : les textes aux couleurs par défaut restent lisibles. */
const SWAP: Record<string, string> = {
  "#16181a": "#ffffff",
  "#ffffff": "#16181a",
  "#5f5d58": "#d6d3cc",
  "#d6d3cc": "#5f5d58",
};
function withBackground(b: Board, background: string): Board {
  if (isDark(b.background) === isDark(background)) return { ...b, background };
  return {
    ...b,
    background,
    items: b.items.map((i) =>
      i.kind === "text" && SWAP[i.color] ? { ...i, color: SWAP[i.color] } : i,
    ),
  };
}

export function MoodBoardEditor({
  id,
  number,
  project,
  client,
  sections,
  mood,
  uploads: initialUploads,
  library: libraryHead = [],
  libraryTotals,
}: Props) {
  const { t: tt, tx } = useT();
  // La bibliothèque entière (des milliers de coloris) n'est lue que si l'on
  // cherche : la page s'ouvre avec le début de chaque éditeur.
  const [libraryAll, setLibraryAll] = useState<LibraryEntry[] | null>(null);
  const libraryAsked = useRef(false);
  const loadLibrary = useCallback(() => {
    if (libraryAsked.current) return;
    libraryAsked.current = true;
    fetch("/app/matieres/liste", { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<LibraryRow[]>) : Promise.reject()))
      .then((rows) => setLibraryAll(rows.map(fromLibraryRow)))
      .catch(() => {
        // Échec : la prochaine recherche réessaie.
        libraryAsked.current = false;
      });
  }, []);
  const library = libraryAll ?? libraryHead;
  const [boards, setBoards] = useState<Board[]>(mood.boards);
  // Pièce ouverte (onglet) et page ouverte dans cette pièce. « Tout le
  // projet » montre les pages de toutes les pièces, sans planche à éditer.
  const firstRoom = sections.find((s) => s.key !== WHOLE_PROJECT)?.key || "";
  const [key, setKey] = useState(firstRoom);
  const [page, setPage] = useState(firstRoom);
  const overview = key === WHOLE_PROJECT;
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
  const [message, setMessage] = useState<{
    tone: "error" | "ok";
    text: string;
    save?: boolean;
  } | null>(null);
  // Ajout fait pendant que la planche est hors de l'écran (téléphone) : un mot en bas le confirme.
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  // Colonne de gauche : photos des produits, ou matières (finitions, textures, échantillons).
  const [shelf, setShelf] = useState<"photos" | "matieres">("photos");
  const materialInput = useRef<HTMLInputElement>(null);
  const [libraryQuery, setLibraryQuery] = useState("");
  const boardRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const ratios = useRef(new Map<string, number>());
  const fileInput = useRef<HTMLInputElement>(null);
  const exportMenu = useRef<HTMLDetailsElement>(null);
  // Bibliothèque : colonne repliable (ordinateur, iPad paysage), panneau bas
  // réglable (iPad portrait, téléphone).
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [sheet, setSheet] = useState<number | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [confirmRecompose, setConfirmRecompose] = useState(false);
  const [cropping, setCropping] = useState<string | null>(null);
  // Remplacement : la prochaine photo ou matière choisie prend la place de cet élément.
  const [replacing, setReplacing] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<string | null>(null);
  const libraryRef = useRef<HTMLElement>(null);

  const section = sections.find((s) => s.key === key);
  const board: Board = boards.find((b) => b.key === page) || {
    key: page,
    background: "#ffffff",
    items: [],
  };
  const pages = roomPages(boards, key);
  const item = board.items.find((i) => i.id === selected) || null;
  const toolsKind = item?.kind || "board";

  // Préférences d'affichage gardées sur l'appareil.
  useEffect(() => {
    try {
      const open = localStorage.getItem("mood-library");
      // Ouverte d'office sur ordinateur (souris) et en panneau bas ; repliée
      // sur iPad paysage, où la planche manque de largeur.
      setLibraryOpen(
        open
          ? open === "1"
          : matchMedia("(pointer: fine)").matches || innerWidth <= 1000,
      );
      const h = Number(localStorage.getItem("mood-sheet"));
      if (h > 0) setSheet(h);
    } catch {
      /* stockage indisponible : réglages par défaut */
    }
  }, []);
  const toggleLibrary = (open = !libraryOpen) => {
    setLibraryOpen(open);
    try {
      localStorage.setItem("mood-library", open ? "1" : "0");
    } catch {
      /* rien */
    }
  };
  useEffect(() => {
    if (!undoToast) return;
    const t = setTimeout(() => setUndoToast(null), 8000);
    return () => clearTimeout(t);
  }, [undoToast]);
  // Remplacement en cours : il s'arrête si l'élément n'est plus choisi.
  useEffect(() => {
    if (replacing && selected !== replacing) setReplacing(null);
  }, [selected, replacing]);

  // Un message de réussite s'efface tout seul ; une erreur reste affichée.
  useEffect(() => {
    if (message?.tone !== "ok") return;
    const t = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(t);
  }, [message]);
  // Le mot de confirmation part en fondu, plus vite qu'il n'est venu.
  const [toastOut, setToastOut] = useState(false);
  useEffect(() => {
    setToastOut(false);
    if (!toast) return;
    const out = setTimeout(() => setToastOut(true), 4000 - SORTIE_MS);
    const t = setTimeout(() => setToast(null), 4000);
    return () => {
      clearTimeout(out);
      clearTimeout(t);
    };
  }, [toast]);

  const resolve = useCallback(
    (src: string) =>
      src.startsWith("upload:")
        ? `/app/quotes/${id}/moodboard/image/${src.slice(7)}`
        : src.startsWith("library:")
          ? `/app/matieres/image/${src.slice(8)}?w=800`
          : sized(src, 1200),
    [id],
  );

  // Vignettes des pages : photos plus petites.
  const thumbResolve = useCallback(
    (src: string) =>
      src.startsWith("upload:")
        ? `/app/quotes/${id}/moodboard/image/${src.slice(7)}`
        : src.startsWith("library:")
          ? `/app/matieres/image/${src.slice(8)}?w=240`
          : sized(src, 300),
    [id],
  );

  // ——— Enregistrement : une seule requête à la fois, la dernière planche gagne.
  const latest = useRef(boards);
  const dirty = useRef(false);
  const inflight = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const sendSave = useCallback(async () => {
    while (dirty.current) {
      dirty.current = false;
      setStatus("saving");
      const body = new FormData();
      body.set("intent", "save");
      body.set("state", JSON.stringify({ boards: latest.current }));
      try {
        const r = await fetch(`/app/quotes/${id}/moodboard/api`, {
          method: "POST",
          body,
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw Error(json.error || "Enregistrement impossible.");
      } catch (e) {
        dirty.current = true;
        setStatus("error");
        setMessage({
          tone: "error",
          save: true,
          text: errorText(e, "Enregistrement impossible."),
        });
        return;
      }
    }
    setStatus("saved");
    // L'enregistrement a repris : l'erreur affichée n'a plus lieu d'être.
    setMessage((m) => (m?.save ? null : m));
  }, [id]);
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inflight.current) await inflight.current;
    if (dirty.current) {
      inflight.current = sendSave().finally(() => (inflight.current = null));
      await inflight.current;
    }
  }, [sendSave]);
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

  /** Change les planches : avec historique (annuler) et enregistrement. */
  const commit = useCallback(
    (next: Board[], snapshot?: Board[]) => {
      setPast((p) => [...p.slice(-49), snapshot || latest.current]);
      setFuture([]);
      setBoards(next);
      scheduleSave(next);
    },
    [scheduleSave],
  );
  // Toujours sur les planches à jour : plusieurs photos importées d'un coup
  // s'ajoutent l'une après l'autre au lieu de se remplacer.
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
      items: b.items.map((i) => (i.id === next.id ? next : i)),
    }));
  const updateItem = (itemId: string, patch: Partial<BoardItem>) =>
    updateBoard((b) => ({
      ...b,
      items: b.items.map((i) =>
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
  const redo = () => {
    if (!future.length) return;
    const next = future[0];
    setFuture(future.slice(1));
    setPast((p) => [...p, boards]);
    setBoards(next);
    scheduleSave(next);
  };

  // ——— Proportions des photos, mesurées une fois.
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
      background = "#ffffff",
      current: BoardItem[] = [],
    ) => {
      // Produits retenus et options d'abord ; à défaut, les photos d'ambiance.
      let pick = s.photos.filter(
        (p) => p.tag === "produit" || p.tag === "option",
      );
      if (!pick.length) pick = s.photos.slice(0, 6);
      const photos = await Promise.all(
        pick.map(async (p) => ({
          src: p.src,
          alt: p.alt,
          ratio: await measure(p.src),
        })),
      );
      const title = s.key === WHOLE_PROJECT ? project : s.title,
        subtitle = s.key === WHOLE_PROJECT ? client : project;
      // Ce que l'architecte a ajouté reste : tout sauf les photos des produits
      // et le titre, que la mise en page refait.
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

  // Première visite : chaque pièce reçoit sa planche disposée automatiquement.
  useEffect(() => {
    const missing = sections.filter(
      (s) =>
        s.key !== WHOLE_PROJECT && !mood.boards.some((b) => b.key === s.key),
    );
    if (!missing.length) return;
    let alive = true;
    void Promise.all(missing.map((s) => layoutFor(s))).then((made) => {
      if (!alive) return;
      setBoards((cur) => {
        const next = [
          ...cur,
          ...made.filter((m) => !cur.some((b) => b.key === m.key)),
        ];
        scheduleSave(next);
        return next;
      });
    });
    return () => {
      alive = false;
    };
    // Une seule fois, à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ——— Ajouts
  const place = (w: number, h: number, at?: { x: number; y: number }) => {
    if (at) return { x: at.x - w / 2, y: at.y - h / 2 };
    // Une place libre, sinon celle qui recouvre le moins.
    return freeSpot(board.items, w, h);
  };
  const addItem = (made: BoardItem, free = false) => {
    const it = keepInside(made);
    // Ajouts rapides (photos, matières mesurées avant d'entrer) : la place
    // libre se cherche sur la planche à jour, pas sur celle d'avant.
    updateBoard((b) => {
      const at = free ? freeSpot(b.items, it.w, it.h) : null;
      return { ...b, items: [...b.items, at ? { ...it, ...at } : it] };
    });
    setSelected(it.id);
    const r = boardRef.current?.getBoundingClientRect();
    if (r && (r.bottom < 120 || r.top > innerHeight - 120))
      setToast(`Ajouté à la planche${section ? ` « ${section.title} »` : ""}.`);
    return it;
  };
  /** Remplace la photo d'un cadre : place et taille gardées. */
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
      items: b.items.map((i) =>
        i.id === itemId && (i.kind === "photo" || i.kind === "material")
          ? replacePhoto(i, { ...next, ratio })
          : i,
      ),
    }));
    setSelected(itemId);
    setMessage({ tone: "ok", text: "Photo remplacée, dans le même cadre." });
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
      text: "Votre texte",
      style: "body",
      color: isDark(board.background) ? "#ffffff" : "#16181a",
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
      color: "#c9b79c",
      label: "",
      w: 0.08,
      h: 0.08 * BOARD_RATIO,
      ...place(0.08, 0.08 * BOARD_RATIO),
    });

  /** Échantillon de matière : photo carrée, nom, éditeur, référence. */
  const addMaterial = async (
    m: { src: string; name: string; maker?: string; reference?: string },
    at?: { x: number; y: number },
    fromLibrary = false,
  ) => {
    if (replacing)
      return replaceWith(replacing, {
        src: m.src,
        alt: m.name,
        ...(fromLibrary
          ? { name: m.name, maker: m.maker, reference: m.reference }
          : {}),
      });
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
  /** Finition Shopify : sa photo d'échantillon, sinon sa couleur. */
  // Étagère de la bibliothèque : rappels stables, pour qu'elle ne se redessine pas à chaque geste.
  const addFinishRef = useRef<(f: PaletteItem) => void>(() => {});
  const onLibraryAdd = useCallback(
    (f: PaletteItem) => addFinishRef.current(f),
    [],
  );
  const libraryThumb = useCallback(
    (f: PaletteItem) => `/app/matieres/image/${f.src.slice(8)}?w=240`,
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
      items: b.items.filter((i) => i.id !== selected),
    }));
    setSelected(null);
    setEditing(null);
  };
  addFinishRef.current = (f) => addFinish(f);
  const reorder = (front: boolean) => {
    if (!item) return;
    updateBoard((b) => {
      const rest = b.items.filter((i) => i.id !== item.id);
      return { ...b, items: front ? [...rest, item] : [item, ...rest] };
    });
  };
  const duplicate = () => {
    if (!item) return;
    addItem({ ...item, id: newId(), x: item.x + 0.02, y: item.y + 0.03 });
  };
  /** Recomposer depuis le devis : après confirmation, et « Annuler » reste proposé. */
  const recompose = async () => {
    setConfirmRecompose(false);
    if (!section) return;
    const made = await layoutFor(section, board.background, board.items);
    updateBoard((b) => ({
      ...made,
      key: b.key,
      ...(b.room ? { room: b.room } : {}),
    }));
    setSelected(null);
    setUndoToast(`Planche « ${section.title} » recomposée depuis le devis.`);
  };
  const cropItem = board.items.find((i) => i.id === cropping);

  // ——— Pages d'une pièce
  /** Insère une page juste après la page ouverte, et l'ouvre. */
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
    const rest = latest.current.filter((b) => b.key !== page);
    // La première page porte la clé de la pièce : la suivante la reprend.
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
    setUndoToast("Page supprimée.");
  };
  // Une page disparue (annuler, suppression) : retour à la première de la pièce.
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
    const rect = boardRef.current!.getBoundingClientRect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const el = (e.currentTarget as HTMLElement).closest<HTMLElement>(".mood-item");
    // Rattrapé pendant son retour au bord : il repart d'où il est, sans saut.
    const shown = el ? currentXY(el) : { x: 0, y: 0 };
    if (el && mode === "move" && (shown.x || shown.y)) {
      el.style.transition = "none";
      el.style.transform = `translate3d(${shown.x}px, ${shown.y}px, 0)`;
    }
    gesture.current = {
      id: it.id,
      mode,
      startX: e.clientX - (mode === "move" ? shown.x : 0),
      startY: e.clientY - (mode === "move" ? shown.y : 0),
      item: it,
      rect,
      moved: false,
      wasSelected: selected === it.id,
      snapshot: boards,
      slop: e.pointerType === "mouse" ? 4 : 8,
      el,
      last: null,
    };
    setSelected(it.id);
    if (editing && editing !== it.id) setEditing(null);
  };
  const onItemMove = (e: ReactPointerEvent) => {
    const g = gesture.current;
    if (!g?.el) return;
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
  const onItemUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const last = g.last;
    if (g.moved && last && g.el) {
      const el = g.el;
      // Ce qu'on voit, en pixels, avant que la place soit enregistrée.
      const shown = currentXY(el);
      flushSync(() =>
        setBoards((cur) =>
          cur.map((b) =>
            b.key === page
              ? { ...b, items: b.items.map((i) => (i.id === last.id ? last : i)) }
              : b,
          ),
        ),
      );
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
      setBoards((cur) => {
        setPast((p) => [...p.slice(-49), g.snapshot]);
        setFuture([]);
        scheduleSave(cur);
        return cur;
      });
    } else if (g.el) {
      g.el.style.transform = "";
      g.el.style.transition = "";
    }
    if (!g.moved && g.wasSelected && g.item.kind === "text") setEditing(g.id);
  };

  // Clavier : flèches, Suppr, Annuler.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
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
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step * BOARD_RATIO],
        ArrowDown: [0, step * BOARD_RATIO],
      };
      const m = moves[e.key];
      if (!m) return;
      e.preventDefault();
      const moved = keepInside({ ...item, x: item.x + m[0], y: item.y + m[1] });
      updateItem(item.id, { x: moved.x, y: moved.y });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  // ——— Photos glissées depuis la colonne (ordinateur) ou des fichiers déposés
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

  // ——— Photos ajoutées par l'architecte
  async function shrink(file: File): Promise<File> {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const png = file.type === "image/png";
    if (
      scale === 1 &&
      file.size < 2_500_000 &&
      ["image/jpeg", "image/png", "image/webp"].includes(file.type)
    )
      return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas
      .getContext("2d")!
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const type = png ? "image/png" : "image/jpeg";
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, type, 0.86),
    );
    if (!blob) throw Error("Photo illisible.");
    return new File(
      [blob],
      file.name.replace(/\.\w+$/, png ? ".png" : ".jpg"),
      { type },
    );
  }
  async function upload(
    files: File[],
    at?: { x: number; y: number },
    asMaterial = false,
  ) {
    setBusy("upload");
    setMessage(null);
    try {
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
          throw Error(json.error || "Envoi impossible.");
        const u = json.upload as Upload;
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
      setMessage({ tone: "error", text: errorText(e, "Envoi impossible.") });
    } finally {
      setBusy(null);
    }
  }
  async function removeUpload(u: Upload) {
    setConfirmDelete(null);
    await flush();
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
    // Le serveur a déjà retiré la photo des planches.
    const next = boards.map((b) => ({
      ...b,
      items: b.items.filter(
        (i) =>
          !((i.kind === "photo" || i.kind === "material") && i.src === src),
      ),
    }));
    setBoards(next);
    latest.current = next;
    setPast([]);
    setFuture([]);
  }

  // ——— Exports
  async function download(
    format: "pptx" | "pdf" | "png" | "docx",
    only?: string,
  ) {
    if (exportMenu.current) exportMenu.current.open = false;
    setBusy(format);
    setMessage(null);
    try {
      await flush();
      if (dirty.current) throw Error("Enregistrez d'abord la planche.");
      const params = new URLSearchParams({ format });
      if (only) params.set("board", only);
      const r = await fetch(`/app/quotes/${id}/moodboard/export?${params}`);
      if (!r.ok)
        throw Error(
          r.status === 404
            ? "La planche est vide."
            : (await r.text()) || "Export impossible.",
        );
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
      setMessage({ tone: "ok", text: `${name} est téléchargé.` });
    } catch (e) {
      setMessage({ tone: "error", text: errorText(e, "Export impossible.") });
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

  const renderItem = (
    it: BoardItem,
    content: ReactNode,
    style: CSSProperties,
  ) => {
    const isSel = it.id === selected;
    const isEditing = it.id === editing && it.kind === "text";
    return (
      <div
        key={it.id}
        style={style}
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
        onDoubleClick={() => it.kind === "text" && setEditing(it.id)}
      >
        {isEditing ? (
          <textarea
            autoFocus
            aria-label={tt("Texte de la planche")}
            value={it.text}
            onChange={(e) => updateItem(it.id, { text: e.target.value })}
            onBlur={() => setEditing(null)}
            onKeyDown={(e) =>
              e.key === "Escape" &&
              (e.currentTarget as HTMLTextAreaElement).blur()
            }
            onFocus={(e) => e.currentTarget.select()}
            style={{
              fontSize: `${TEXT_STYLES[it.style].size}cqw`,
              color: it.color,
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
            onPointerMove={onItemMove}
            onPointerUp={onItemUp}
            onPointerCancel={onItemUp}
          />
        )}
      </div>
    );
  };

  const saveLabel =
    status === "saving"
      ? "Enregistrement…"
      : status === "error"
        ? "Non enregistré"
        : "Enregistré";
  const nonEmpty = boards.some((b) => b.items.length);
  // Première ouverture : la planche de la pièce se dispose encore.
  const preparing =
    !!section && !overview && !boards.some((b) => b.key === page);
  const exporting = busy && busy !== "upload";
  const quoteLink = `/app/quotes/${id}`;
  // Menus « ⋯ » et « Exporter » : un choix les referme.
  const closeMenus = () =>
    document
      .querySelectorAll<HTMLDetailsElement>(".mbe details[open]")
      .forEach((d) => (d.open = false));
  const act = (fn: () => void) => () => {
    closeMenus();
    fn();
  };
  const startReplace = () => {
    if (!item) return;
    setReplacing(item.id);
    setShelf(item.kind === "material" ? "matieres" : "photos");
    toggleLibrary(true);
    // Panneau bas (tablette, téléphone) : la bibliothèque vient à l'écran.
    requestAnimationFrame(() =>
      libraryRef.current?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      }),
    );
  };
  // Toutes les pages non vides, pièce après pièce.
  const roomTitle = (room: string) =>
    sections.find((s) => s.key === room)?.title || "";
  const presentable = projectPages(
    boards,
    sections.map((s) => s.key),
  )
    .filter((b) => b.items.length)
    .map((b, _i, all) => {
      const same = all.filter((x) => roomOf(x) === roomOf(b));
      return {
        key: b.key,
        room: roomOf(b),
        title:
          same.length > 1
            ? `${roomTitle(roomOf(b))} · ${same.indexOf(b) + 1}/${same.length}`
            : roomTitle(roomOf(b)),
        board: b,
      };
    });

  /** Actions rangées dans « ⋯ » : rares, ou de mise au point. */
  const arrange = item && (
    <>
      <span className="mood-menu-label">{tt("Disposition")}</span>
      <button type="button" onClick={act(() => reorder(true))}>
        {tt("Premier plan")}
      </button>
      <button type="button" onClick={act(() => reorder(false))}>
        {tt("Arrière-plan")}
      </button>
      <button type="button" onClick={act(duplicate)}>
        {tt("Dupliquer")}
      </button>
      {/* Constat 20 : taille et position par pas, sans geste fin. */}
      <button
        type="button"
        onClick={() => replaceItem(stepSize(item, 1 / 1.1))}
      >
        {tt("Réduire")}
      </button>
      <button type="button" onClick={() => replaceItem(stepSize(item, 1.1))}>
        {tt("Agrandir")}
      </button>
      <button type="button" onClick={act(() => replaceItem(snapToGrid(item)))}>
        {tt("Aligner sur la grille")}
      </button>
    </>
  );
  const more = (children: ReactNode) => (
    <details className="action-menu mbe-more">
      <summary aria-label={tt("Autres actions")} title={tt("Autres actions")}>
        <DotsIcon />
      </summary>
      <div>{children}</div>
    </details>
  );
  const historyButtons = (
    <>
      <button
        type="button"
        className="mbe-icon"
        disabled={!past.length}
        onClick={undo}
        title={tt("Annuler (Ctrl Z)")}
        aria-label={tt("Annuler")}
      >
        <HistoryIcon />
      </button>
      <button
        type="button"
        className="mbe-icon"
        disabled={!future.length}
        onClick={redo}
        title={tt("Rétablir (Ctrl Maj Z)")}
        aria-label={tt("Rétablir")}
      >
        <HistoryIcon redo />
      </button>
    </>
  );

  return (
    <main
      className={`mbe${libraryOpen ? "" : " mbe-library-closed"}${overview ? " mbe-overview-mode" : ""}`}
    >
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
          <span className="mbe-project" title={`${number} · ${project}`}>
            {number} · {project}
          </span>
        </div>
        {sections.length > 0 && (
          <>
            <span className="mbe-spacer" />
            <span
              className={`mbe-status ${status}`}
              role="status"
              title={saveLabel}
            >
              <span className="mbe-status-dot" aria-hidden="true" />
              <span className="mbe-label">{saveLabel}</span>
            </span>
            <span className="mbe-history">{historyButtons}</span>
            <details
              ref={exportMenu}
              className="action-menu mood-export mbe-export"
            >
              <summary
                aria-busy={exporting ? true : undefined}
                title={tt("Exporter")}
              >
                <ExportIcon />
                <span className="mbe-label">
                  {exporting ? tt("Préparation…") : tt("Exporter")}
                </span>
              </summary>
              <div>
                <span className="mood-menu-label">{tt("Tout le projet")}</span>
                <button
                  disabled={!!busy || !nonEmpty}
                  onClick={() => download("pptx")}
                >
                  {tx("PowerPoint{el}", { el: <small>
                    {tt("Pour Canva et Keynote")}
                  </small> })}
                </button>
                <button
                  disabled={!!busy || !nonEmpty}
                  onClick={() => download("docx")}
                >
                  {tx("Word{el}", { el: <small>{tt("Une page par planche")}</small> })}
                </button>
                <button
                  disabled={!!busy || !nonEmpty}
                  onClick={() => download("pdf")}
                >
                  {tx("PDF{el}", { el: <small>{tt("Une page par planche")}</small> })}
                </button>
                {!overview && (
                  <>
                    <span className="mood-menu-label">{tt("Page ouverte")}</span>
                    <button
                      disabled={!!busy || !board.items.length}
                      onClick={() => download("pdf", page)}
                    >
                      {tx("PDF{el}", { el: <small>
                        {tx("{v1}, une page", { v1: section?.title || tt("Cette planche") })}
                      </small> })}
                    </button>
                    <button
                      disabled={!!busy || !board.items.length}
                      onClick={() => download("png", page)}
                    >
                      {tx("Image HD{el}", { el: <small>{tt("PNG 3840 × 2160, pour Photoshop")}</small> })}
                    </button>
                  </>
                )}
              </div>
            </details>
            <button
              type="button"
              className="primary mbe-present"
              disabled={!presentable.length}
              onClick={() => {
                setSelected(null);
                setEditing(null);
                setPresenting(true);
              }}
              title={tt("Présenter au client, en plein écran")}
            >
              <PlayIcon />
              <span className="mbe-label">{tt("Présenter")}</span>
            </button>
          </>
        )}
      </header>

      {sections.length > 1 && (
        <nav className="mbe-rooms" aria-label={tt("Pièces")}>
          <div role="tablist" aria-label={tt("Planches")}>
            {sections.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={s.key === key}
                className={s.key === key ? "active" : ""}
                title={s.title}
                onClick={() => openRoom(s.key)}
              >
                {s.title}
              </button>
            ))}
          </div>
        </nav>
      )}

      {sections.length === 0 ? (
        <section className="empty-state mood-empty mbe-empty">
          <h2>{tt("Aucun produit dans ce devis")}</h2>
          <p>
            {tt("Ajoutez des produits au devis : chaque pièce aura sa planche.")}
          </p>
          <Link className="button primary" to={quoteLink}>
            {tt("Ouvrir le devis")}
          </Link>
        </section>
      ) : overview ? (
        <ProjectOverview
          rooms={sections.filter((s) => s.key !== WHOLE_PROJECT)}
          boards={boards}
          resolve={thumbResolve}
          onOpen={openRoom}
        />
      ) : (
        <div className="mbe-body">
          <section
            className="mbe-stage"
            aria-label={tt("Planche {v1}", { v1: section?.title || "" })}
          >
            <div
              className="mbe-toolbar"
              role="toolbar"
              aria-label={tt("Mise en forme")}
            >
              <div className="mbe-tools" key={toolsKind}>
                {!item && (
                  <>
                    <button
                      type="button"
                      onClick={addText}
                      disabled={preparing}
                    >
                      <PlusIcon /> {" "}{tt("Texte")}
                    </button>
                    <button
                      type="button"
                      onClick={addColor}
                      disabled={preparing}
                    >
                      <PlusIcon /> {" "}{tt("Couleur")}
                    </button>
                    <button
                      type="button"
                      disabled={busy === "upload" || preparing}
                      onClick={() => fileInput.current?.click()}
                    >
                      <PlusIcon /> {busy === "upload" ? tt("Envoi…") : tt("Photo")}
                    </button>
                    <span className="mood-sep mbe-wide" aria-hidden="true" />
                    <span className="mbe-wide mbe-inline">
                      <span className="mood-label" id="mood-bg-label">
                        {tt("Fond")}
                      </span>
                      <span
                        className="mood-swatches"
                        role="group"
                        aria-labelledby="mood-bg-label"
                      >
                        {BACKGROUNDS.map((bg) => (
                          <button
                            key={bg.value}
                            type="button"
                            className={`mood-swatch${board.background === bg.value ? " active" : ""}`}
                            aria-label={tt("Fond {label}", { label: bg.label })}
                            title={bg.label}
                            aria-pressed={board.background === bg.value}
                            disabled={preparing}
                            onClick={() =>
                              updateBoard((b) => withBackground(b, bg.value))
                            }
                          >
                            <span style={{ background: bg.value }} />
                          </button>
                        ))}
                      </span>
                    </span>
                    {more(
                      <>
                        <span className="mood-menu-label mbe-narrow">{tt("Fond")}</span>
                        {BACKGROUNDS.map((bg) => (
                          <button
                            key={bg.value}
                            type="button"
                            className="mbe-narrow mbe-menu-swatch"
                            aria-pressed={board.background === bg.value}
                            disabled={preparing}
                            onClick={act(() =>
                              updateBoard((b) => withBackground(b, bg.value)),
                            )}
                          >
                            <span
                              className="mbe-dot"
                              style={{ background: bg.value }}
                              aria-hidden="true"
                            />
                            {bg.label}
                          </button>
                        ))}
                        <span className="mood-menu-label">{tt("Planche")}</span>
                        <button
                          type="button"
                          disabled={preparing}
                          onClick={act(() => setConfirmRecompose(true))}
                        >
                          {tx("Recomposer depuis le devis…{el}", { el: <small>
                            {tt("Photos en grille")}
                          </small> })}
                        </button>
                      </>,
                    )}
                  </>
                )}
                {(item?.kind === "photo" || item?.kind === "material") && (
                  <>
                    <button type="button" onClick={() => setCropping(item.id)}>
                      <CropIcon /> {" "}{tt("Recadrer")}
                    </button>
                    <button
                      type="button"
                      className={replacing === item.id ? "active" : ""}
                      aria-pressed={replacing === item.id}
                      onClick={() =>
                        replacing ? setReplacing(null) : startReplace()
                      }
                    >
                      <SwapIcon /> {" "}{tt("Remplacer")}
                    </button>
                  </>
                )}
                {item?.kind === "material" && (
                  <details className="action-menu mbe-caption">
                    <summary>{tt("Légende")}</summary>
                    <div>
                      <label className="mbe-field">
                        <span>{tt("Nom")}</span>
                        <input
                          type="text"
                          placeholder={tt("Ex. Hallingdal 65")}
                          maxLength={120}
                          value={item.name}
                          onChange={(e) =>
                            updateItem(item.id, { name: e.target.value })
                          }
                        />
                      </label>
                      <label className="mbe-field">
                        <span>{tt("Éditeur")}</span>
                        <input
                          type="text"
                          placeholder={tt("Ex. Kvadrat")}
                          maxLength={120}
                          value={item.maker}
                          onChange={(e) =>
                            updateItem(item.id, { maker: e.target.value })
                          }
                        />
                      </label>
                      <label className="mbe-field">
                        <span>{tt("Référence")}</span>
                        <input
                          type="text"
                          placeholder={tt("Ex. 130")}
                          maxLength={120}
                          value={item.reference}
                          onChange={(e) =>
                            updateItem(item.id, { reference: e.target.value })
                          }
                        />
                      </label>
                    </div>
                  </details>
                )}
                {item?.kind === "text" && (
                  <>
                    <button type="button" onClick={() => setEditing(item.id)}>
                      {tt("Modifier")}
                    </button>
                    <select
                      aria-label={tt("Style du texte")}
                      value={item.style}
                      onChange={(e) =>
                        updateItem(item.id, {
                          style: e.target.value as TextStyle,
                        })
                      }
                    >
                      {Object.entries(TEXT_STYLES).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <span
                      className="mood-group mbe-wide"
                      role="group"
                      aria-label={tt("Alignement")}
                    >
                      {ALIGNS.map((a) => (
                        <button
                          key={a.value}
                          type="button"
                          className={`mood-icon mbe-icon${item.align === a.value ? " active" : ""}`}
                          aria-label={a.label}
                          title={a.label}
                          aria-pressed={item.align === a.value}
                          onClick={() =>
                            updateItem(item.id, { align: a.value })
                          }
                        >
                          <AlignIcon align={a.value} />
                        </button>
                      ))}
                    </span>
                    <span
                      className="mood-swatches mbe-wide"
                      role="group"
                      aria-label={tt("Couleur du texte")}
                    >
                      {INKS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`mood-swatch${item.color === c ? " active" : ""}`}
                          aria-label={tt("Texte {v1}", { v1: INK_NAMES[c] })}
                          title={INK_NAMES[c]}
                          aria-pressed={item.color === c}
                          onClick={() => updateItem(item.id, { color: c })}
                        >
                          <span style={{ background: c }} />
                        </button>
                      ))}
                    </span>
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
                    <input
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
                          <span className="mood-menu-label mbe-narrow">
                            {tt("Alignement")}
                          </span>
                          {ALIGNS.map((a) => (
                            <button
                              key={a.value}
                              type="button"
                              className="mbe-narrow"
                              aria-pressed={item.align === a.value}
                              onClick={act(() =>
                                updateItem(item.id, { align: a.value }),
                              )}
                            >
                              {a.label}
                            </button>
                          ))}
                          <span className="mood-menu-label mbe-narrow">
                            {tt("Couleur du texte")}
                          </span>
                          {INKS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              className="mbe-narrow mbe-menu-swatch"
                              aria-pressed={item.color === c}
                              onClick={act(() =>
                                updateItem(item.id, { color: c }),
                              )}
                            >
                              <span
                                className="mbe-dot"
                                style={{ background: c }}
                                aria-hidden="true"
                              />
                              {INK_NAMES[c][0].toUpperCase() +
                                INK_NAMES[c].slice(1)}
                            </button>
                          ))}
                        </>
                      )}
                      {arrange}
                    </>,
                  )}
              </div>
              <span className="mbe-toolbar-end">
                {item && (
                  <button
                    type="button"
                    className="mbe-remove"
                    onClick={removeSelected}
                    title={tt("Retirer de la planche (Suppr)")}
                  >
                    <TrashIcon />
                    <span className="mbe-label">{tt("Retirer")}</span>
                  </button>
                )}
              </span>
            </div>

            {replacing && (
              <p className="mbe-replace" role="status">
                <span>
                  {tt("Choisissez une photo de la bibliothèque, ou")}{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => fileInput.current?.click()}
                  >
                    {tt("importez-en une")}
                  </button>
                  .
                </span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setReplacing(null)}
                >
                  {tt("Annuler")}
                </button>
              </p>
            )}
            {message && (
              <p
                role={message.tone === "error" ? "alert" : "status"}
                className={`mood-message mbe-message ${message.tone === "error" ? "error" : "success"}`}
              >
                <span>{message.text}</span>
                {message.tone === "error" && (
                  <span className="mood-message-actions">
                    {message.save && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          setStatus("saving");
                          void flush();
                        }}
                      >
                        {tt("Réessayer")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setMessage(null)}
                    >
                      {tt("Fermer")}
                    </button>
                  </span>
                )}
              </p>
            )}

            <div className="mbe-canvas-area">
              <div
                ref={boardRef}
                className={`mood-board mbe-board${dropping ? " drop-over" : ""}`}
                aria-busy={preparing || undefined}
                onPointerDown={(e) => {
                  if (
                    e.target === e.currentTarget ||
                    (e.target as HTMLElement).classList.contains("mood-canvas")
                  ) {
                    setSelected(null);
                    setEditing(null);
                    closeMenus();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  setDropping(true);
                }}
                onDragLeave={() => setDropping(false)}
                onDrop={onDrop}
              >
                <BoardView
                  board={board}
                  resolve={resolve}
                  renderItem={renderItem}
                  className="mood-canvas"
                />
                {preparing ? (
                  <div className="mood-board-state" role="status">
                    <span className="mood-spinner" aria-hidden="true" />
                    {tt("Mise en page de la planche…")}
                  </div>
                ) : (
                  !board.items.length && (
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
                  {pages.map((b, n) => (
                    <li key={b.key}>
                      <button
                        type="button"
                        className={`mbe-page${b.key === page ? " active" : ""}`}
                        aria-current={b.key === page ? "page" : undefined}
                        aria-label={tt("Page {v1}", { v1: n + 1 })}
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
                        />
                        <span className="mbe-page-number">{n + 1}</span>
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
                <details className="action-menu mbe-more mbe-page-menu">
                  <summary
                    aria-label={tt("Actions de la page")}
                    title={tt("Actions de la page")}
                  >
                    <DotsIcon />
                  </summary>
                  <div>
                    <span className="mood-menu-label">
                      {tx("Page {v1}", { v1: Math.max(1, pages.findIndex((b) => b.key === page) + 1) })}
                    </span>
                    <button
                      type="button"
                      onClick={act(copyPage)}
                      disabled={preparing}
                    >
                      {tt("Dupliquer la page")}
                    </button>
                    <button
                      type="button"
                      onClick={act(addPage)}
                      disabled={preparing}
                    >
                      {tt("Nouvelle page vide")}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={act(deletePage)}
                      disabled={pages.length < 2}
                    >
                      {tx("Supprimer la page{v1}", { v1: pages.length < 2 && (
                        <small>{tt("Une pièce garde au moins une page")}</small>
                      ) })}
                    </button>
                  </div>
                </details>
              </div>
              <p className="muted mbe-hint">
                <span className="hint-fine">
                  {tt("Glissez pour déplacer, tirez le coin pour la taille, double-cliquez un texte pour l’écrire.")}
                </span>
                <span className="hint-coarse">
                  {tt("Touchez pour choisir, glissez pour déplacer, retouchez un texte pour l’écrire.")}
                </span>
              </p>
            </div>
          </section>

          <aside
            id="mbe-library"
            ref={libraryRef}
            className={`mbe-library${replacing ? " replacing" : ""}`}
            data-no-steady=""
            aria-label={tt("Bibliothèque")}
            style={
              sheet
                ? ({ "--mbe-sheet": `${sheet}px` } as CSSProperties)
                : undefined
            }
          >
            <SheetHandle
              onCollapse={() => toggleLibrary(false)}
              onDone={(h) => {
                setSheet(h);
                try {
                  localStorage.setItem("mood-sheet", String(Math.round(h)));
                } catch {
                  /* rien */
                }
              }}
            />
            <div className="mbe-library-head">
              <div
                className="mood-shelf-tabs"
                role="tablist"
                aria-label={tt("Contenu de la bibliothèque")}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={shelf === "photos"}
                  className={shelf === "photos" ? "active" : ""}
                  onClick={() => {
                    setShelf("photos");
                    toggleLibrary(true);
                  }}
                >
                  {tt("Photos")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={shelf === "matieres"}
                  className={shelf === "matieres" ? "active" : ""}
                  onClick={() => {
                    setShelf("matieres");
                    toggleLibrary(true);
                  }}
                >
                  {tt("Matières")}
                </button>
              </div>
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
              {shelf === "photos" ? (
                <>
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
                  {palette.length > 0 ? (
                    <ul className="mood-photos">
                      {palette.map((p) => {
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
                                src={
                                  p.src.startsWith("upload:")
                                    ? resolve(p.src)
                                    : sized(p.src, 400)
                                }
                                alt=""
                                loading="lazy"
                              />
                              <span className={`mood-tag tag-${p.tag}`}>
                                {TAGS[p.tag]}
                              </span>
                              <span className="mood-photo-name">
                                {p.alt || tt("Photo")}
                              </span>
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
                                  <button
                                    type="button"
                                    className="danger"
                                    onClick={() => void removeUpload(u)}
                                  >
                                    {tt("Supprimer")}
                                  </button>
                                  <button
                                    type="button"
                                    autoFocus
                                    onClick={() => setConfirmDelete(null)}
                                  >
                                    {tt("Garder")}
                                  </button>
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
                </>
              ) : (
                <div className="mood-materials">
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
                  {(section?.finishes.length || 0) > 0 && (
                    <MaterialGroup
                      label={tt("Finitions des produits")}
                      items={section!.finishes.map((f) => ({
                        ...f,
                        key: `${f.src || f.color}-${f.alt}`,
                      }))}
                      onAdd={(f) => addFinish(f)}
                      thumb={(f) => (f.src ? sized(f.src, 300) : "")}
                      disabled={preparing}
                    />
                  )}
                  {uploads.length > 0 && (
                    <MaterialGroup
                      label={tt("Mes photos")}
                      items={uploads.map((u) => ({
                        key: u.id,
                        src: `upload:${u.id}`,
                        alt: u.name.replace(/\.\w+$/, ""),
                        tag: "ajout" as const,
                      }))}
                      onAdd={(f) =>
                        void addMaterial({ src: f.src, name: f.alt })
                      }
                      thumb={(f) => resolve(f.src)}
                      disabled={preparing}
                    />
                  )}
                  {library.length > 0 && (
                    <LibraryShelf
                      library={library}
                      totals={libraryAll ? undefined : libraryTotals}
                      onNeedAll={loadLibrary}
                      query={libraryQuery}
                      onQuery={setLibraryQuery}
                      onAdd={onLibraryAdd}
                      thumb={libraryThumb}
                      disabled={preparing}
                    />
                  )}
                  {TEXTURE_GROUPS.map((g) => (
                    <MaterialGroup
                      key={g.label}
                      label={g.label}
                      items={g.items.map((t) => ({
                        key: t.id,
                        src: textureUrl(t.id),
                        alt: t.name,
                        tag: "finition" as const,
                      }))}
                      onAdd={(f) =>
                        void addMaterial({ src: f.src, name: f.alt })
                      }
                      thumb={(f) => f.src}
                      disabled={preparing}
                    />
                  ))}
                  <p className="muted mood-hint">
                    {tt("Textures Poly Haven, CC0.")}
                  </p>
                </div>
              )}
            </div>
          </aside>
          {sections.length > 0 && !overview && (
            <button
              type="button"
              className="mbe-library-edge"
              data-no-steady=""
              aria-controls="mbe-library"
              aria-expanded={libraryOpen}
              title={
                libraryOpen
                  ? tt("Replier la bibliothèque")
                  : tt("Ouvrir la bibliothèque")
              }
              onClick={() => toggleLibrary()}
            >
              <ChevronIcon />
              <span className="mbe-sr">
                {libraryOpen
                  ? tt("Replier la bibliothèque")
                  : tt("Ouvrir la bibliothèque")}
              </span>
            </button>
          )}
        </div>
      )}
      {(toast || undoToast) && (
        <div
          className="catalogue-toast mood-toast mbe-toast"
          role="status"
          data-sortie={toastOut && !undoToast ? "" : undefined}
        >
          <span>{undoToast || toast}</span>
          {undoToast ? (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setUndoToast(null);
                undo();
              }}
            >
              {tt("Annuler")}
            </button>
          ) : (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setToast(null);
                boardRef.current?.scrollIntoView({
                  block: "center",
                  behavior: "smooth",
                });
              }}
            >
              {tt("Voir")}
            </button>
          )}
        </div>
      )}
      {confirmRecompose && section && (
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
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmRecompose(false)}
              >
                {tt("Garder ma planche")}
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => void recompose()}
              >
                {tt("Recomposer")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {cropItem &&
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
      {presenting && (
        <Presenter
          slides={presentable}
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
  );
}

/**
 * « Tout le projet » (Cyril, 09/12/2026) : toutes les pages faites dans les
 * pièces, pièce après pièce. Un clic ouvre la page dans sa pièce.
 */
function ProjectOverview({
  rooms,
  boards,
  resolve,
  onOpen,
}: {
  rooms: BoardSection[];
  boards: Board[];
  resolve: (src: string) => string;
  onOpen: (room: string, page: string) => void;
}) {
  const { t, tx } = useT();
  return (
    <div className="mbe-overview">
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
                    aria-label={t("{title}, page {v2}", { title: r.title, v2: n + 1 })}
                  >
                    <BoardView
                      board={b}
                      resolve={resolve}
                      className="mbe-page-thumb"
                    />
                    <span>{tx("Page {v1}", { v1: n + 1 })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/**
 * Poignée du panneau bas (tablette, téléphone) : on la tire pour régler sa
 * hauteur. Pendant le geste, seule la hauteur du panneau change, écrite sur
 * l'élément : l'éditeur ne se redessine pas. Au-delà des bornes, le panneau
 * résiste ; un balayage rapide vers le bas le replie.
 */
function SheetHandle({
  onDone,
  onCollapse,
}: {
  onDone: (h: number) => void;
  onCollapse: () => void;
}) {
  const { t } = useT();
  const drag = useRef<{
    id: number;
    y: number;
    h: number;
    last: number;
    panel: HTMLElement;
    v: ReturnType<typeof velocityTracker>;
  } | null>(null);
  const bounds = () => [96, innerHeight * 0.75] as const;
  const limit = (h: number) => {
    const [min, max] = bounds();
    return Math.min(max, Math.max(min, h));
  };
  const release = (panel: HTMLElement, h: number) => {
    // Retour rapide dans les bornes, puis la hauteur repasse par React.
    panel.style.transition = prefersReducedMotion() ? "none" : `height ${SNAP_BACK}`;
    panel.style.height = `${h}px`;
    const done = () => {
      if (drag.current) return; // repris au doigt entre-temps
      // La variable d'abord : la hauteur ne saute pas avant le rendu suivant.
      panel.style.setProperty("--mbe-sheet", `${h}px`);
      panel.style.transition = "";
      panel.style.height = "";
      onDone(h);
    };
    if (prefersReducedMotion() || Math.abs(panel.getBoundingClientRect().height - h) < 1) done();
    else afterTransition(panel, "height", 200, done);
  };
  return (
    <div
      className="mbe-sheet-handle"
      role="separator"
      aria-orientation="horizontal"
      aria-label={t("Hauteur de la bibliothèque")}
      tabIndex={0}
      onKeyDown={(e) => {
        const panel = (
          e.currentTarget.parentElement as HTMLElement
        ).getBoundingClientRect().height;
        const step = e.key === "ArrowUp" ? 40 : e.key === "ArrowDown" ? -40 : 0;
        if (!step) return;
        e.preventDefault();
        onDone(limit(panel + step));
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const panel = e.currentTarget.parentElement as HTMLElement;
        const h = panel.getBoundingClientRect().height;
        panel.style.transition = "none";
        panel.style.height = `${h}px`;
        const v = velocityTracker();
        v.add(e.clientY);
        drag.current = { id: e.pointerId, y: e.clientY, h, last: h, panel, v };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const [min, max] = bounds();
        d.last = rubberBand(d.h + d.y - e.clientY, min, max);
        d.v.add(e.clientY);
        d.panel.style.height = `${d.last}px`;
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.id !== e.pointerId) return;
        // Vers le bas, vite, ou tiré nettement sous la hauteur minimale : replié.
        const [min] = bounds();
        if ((d.v.velocity() > FLICK && d.last < d.h) || d.last < min - 24) {
          d.panel.style.transition = "";
          d.panel.style.height = "";
          onCollapse();
          return;
        }
        release(d.panel, limit(d.last));
      }}
      onPointerCancel={() => {
        const d = drag.current;
        drag.current = null;
        if (d) release(d.panel, limit(d.h));
      }}
    >
      <span aria-hidden="true" />
    </div>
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
const DotsIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="3.5" cy="8" r="1.3" fill="currentColor" />
    <circle cx="8" cy="8" r="1.3" fill="currentColor" />
    <circle cx="12.5" cy="8" r="1.3" fill="currentColor" />
  </svg>
);
const PlusIcon = () => (
  <Icon size={14}>
    <path d="M8 3v10M3 8h10" />
  </Icon>
);
const PlayIcon = () => (
  <svg
    width="14"
    height="14"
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

/** Bibliothèque Mikado : tissus en magasin, par éditeur, avec recherche. */
const LibraryShelf = memo(function LibraryShelf({
  library,
  totals,
  onNeedAll,
  query,
  onQuery,
  onAdd,
  thumb,
  disabled,
}: {
  library: LibraryEntry[];
  /** Nombre réel par éditeur tant que `library` n'en porte que le début. */
  totals?: Record<string, number>;
  /** Demande la bibliothèque entière : appelé dès qu'on cherche. */
  onNeedAll: () => void;
  query: string;
  onQuery: (q: string) => void;
  onAdd: (item: PaletteItem) => void;
  thumb: (item: PaletteItem) => string;
  disabled?: boolean;
}) {
  const { t, tx } = useT();
  // 18 000 coloris : le tri ne se refait que si la recherche change.
  const groups = useMemo(
    () =>
      groupLibrary(
        query.trim() ? library.filter((m) => matchLibrary(m, query)) : library,
      ),
    [library, query],
  );
  // Recherche lancée sur le seul début de la bibliothèque : résultat provisoire.
  const partial = !!totals && !!query.trim();
  return (
    <div className="mood-library">
      <label className="mood-material-field mood-library-search">
        <span>{t("Bibliothèque Mikado Pro")}</span>
        <input
          type="search"
          value={query}
          placeholder={t("Ex. Hallingdal 130")}
          onFocus={onNeedAll}
          onChange={(e) => {
            onNeedAll();
            onQuery(e.target.value);
          }}
        />
      </label>
      {/* Tant que la bibliothèque entière arrive, une recherche sans résultat
          dans le début ne dit pas encore « aucune ». */}
      {groups.length === 0 && !partial && (
        <p className="muted mood-hint">{t("Aucune matière ne correspond.")}</p>
      )}
      {groups.map((g) => {
        const total = partial ? g.items.length : (totals?.[g.maker] ?? g.items.length);
        return (
        <div key={g.maker}>
          <MaterialGroup
            label={`${g.maker} (${total})`}
            items={g.items.slice(0, LIBRARY_SHOWN).map((m) => ({
              key: m.id,
              src: `library:${m.id}`,
              alt: libraryLabel(m),
              name: m.collection,
              reference: m.colour,
              maker: m.maker,
              tag: "finition" as const,
            }))}
            onAdd={onAdd}
            thumb={thumb}
            disabled={disabled}
          />
          {total > LIBRARY_SHOWN && (
            <p className="muted mood-hint">
              {tx("{v1} autres : affinez.", { v1: total - LIBRARY_SHOWN })}
            </p>
          )}
        </div>
        );
      })}
    </div>
  );
});

/** Groupe de matières dans la colonne : vignettes carrées, toucher ou glisser. */
function MaterialGroup({
  label,
  items,
  onAdd,
  thumb,
  disabled,
}: {
  label: string;
  items: (PaletteItem & { key: string })[];
  onAdd: (item: PaletteItem) => void;
  thumb: (item: PaletteItem) => string;
  disabled?: boolean;
}) {
  const { t } = useT();
  return (
    <section className="mood-material-group" aria-label={label}>
      <h3>{label}</h3>
      <ul>
        {items.map((m) => {
          const src = thumb(m);
          return (
            <li key={m.key}>
              <button
                type="button"
                className="mood-material"
                draggable
                disabled={disabled}
                title={m.maker ? `${m.alt} · ${m.maker}` : m.alt}
                aria-label={t("Ajouter la matière {alt}", { alt: m.alt })}
                onDragStart={(e) => {
                  const { key: _key, ...data } = m;
                  e.dataTransfer.setData(
                    "application/x-mood-material",
                    JSON.stringify(data),
                  );
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onAdd(m)}
              >
                {src ? (
                  <img
                    src={src}
                    alt=""
                    loading="lazy"
                    onError={(e) => {
                      // Texture indisponible : la vignette disparaît.
                      (
                        e.currentTarget.closest("li") as HTMLElement | null
                      )?.setAttribute("hidden", "");
                    }}
                  />
                ) : (
                  <span
                    className="mood-material-color"
                    style={{ background: m.color }}
                  />
                )}
                <span className="mood-photo-name">{m.name ?? m.alt}</span>
                {m.reference && (
                  <span className="mood-photo-name mood-material-colour">
                    {m.reference}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
