import { z } from "zod";
import { renameKeys } from "./legacy-keys";
import { TEXTURE_SOURCE } from "./materials";
import { LIBRARY_SOURCE } from "./library";
import { jeton } from "../design/jetons";

export const MAX_UPLOADS = 60;
export const MAX_BOARD_TEXT = 2000;

export const BOARD_RATIO = 16 / 9;
export const WHOLE_PROJECT = "projet";

export const BACKGROUNDS = [
  { value: jeton("--couleur-ffffff"), label: "Blanc" },
  { value: jeton("--couleur-f4f1ea"), label: "Lin" },
  { value: jeton("--couleur-e9e3d8"), label: "Sable" },
  { value: jeton("--couleur-2b2e31"), label: "Anthracite" },
] as const;

export const TEXT_STYLES = {
  title: { label: "Titre", sizePctOfBoardWidth: 3.2, weight: 400 },
  body: { label: "Texte", sizePctOfBoardWidth: 1.5, weight: 400 },
  small: { label: "Légende", sizePctOfBoardWidth: 1.1, weight: 400 },
} as const;
export type TextStyle = keyof typeof TEXT_STYLES;

const fraction = z.number().min(-1).max(2);
const size = z.number().min(0.02).max(1.5);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);

const PAGE_MARK = "#p";
const ROOM_IN_PAGE_KEY = new RegExp(`^(.*)${PAGE_MARK}[a-z0-9]+$`);
const pageKeySchema = z.string().min(1).max(100);

export const photoSource = z
  .string()
  .max(200000)
  .refine(
    (s) =>
      s.startsWith('https://cdn.shopify.com/') ||
      /^upload:[a-z0-9]{10,40}$/.test(s) ||
      /^data:image\/svg\+xml[;,]/.test(s) ||
      TEXTURE_SOURCE.test(s) ||
      LIBRARY_SOURCE.test(s),
    "Photo non reconnue.",
  );

export const cropSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.02).max(1),
  h: z.number().min(0.02).max(1),
});
export type Crop = z.infer<typeof cropSchema>;

const base = {
  id: z.string().min(1).max(60),
  x: fraction,
  y: fraction,
  w: size,
  h: size,
};
export const itemSchema = z.discriminatedUnion("kind", [
  z.object({
    ...base,
    kind: z.literal("photo"),
    src: photoSource,
    ratio: z.number().min(0.1).max(10),
    alt: z.string().max(250).default(""),
    crop: cropSchema.optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("text"),
    text: z.string().max(MAX_BOARD_TEXT),
    style: z.enum(["title", "body", "small"]).default("body"),
    color: hex.default(jeton("--couleur-16181a")),
    align: z.enum(["left", "center", "right"]).default("left"),
  }),
  z.object({
    ...base,
    kind: z.literal("material"),
    src: photoSource,
    ratio: z.number().min(0.1).max(10),
    name: z.string().max(120).default(""),
    maker: z.string().max(120).default(""),
    reference: z.string().max(120).default(""),
    crop: cropSchema.optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("color"),
    color: hex,
    label: z.string().max(80).default(""),
  }),
]);
export type BoardItem = z.infer<typeof itemSchema>;
export type PhotoItem = Extract<BoardItem, { kind: "photo" }>;
export type TextItem = Extract<BoardItem, { kind: "text" }>;
export type ColorItem = Extract<BoardItem, { kind: "color" }>;
export type MaterialItem = Extract<BoardItem, { kind: "material" }>;

export function materialCaption(m: { maker: string; reference: string }) {
  return [m.maker, m.reference].filter(Boolean).join(" · ");
}

export const boardSchema = z.object({
  key: pageKeySchema,
  room: z.string().min(1).max(100).optional(),
  background: hex.default(jeton("--couleur-ffffff")),
  // Ordre = superposition : le dernier est au premier plan.
  itemsBackToFront: z.array(itemSchema).max(80),
});
export type Board = z.infer<typeof boardSchema>;

export function restack(items: BoardItem[], id: string, to: "front" | "back"): BoardItem[] {
  const item = items.find((i) => i.id === id);
  if (!item) return items;
  const rest = items.filter((i) => i.id !== id);
  return to === "front" ? [...rest, item] : [item, ...rest];
}

export const moodSchema = z.preprocess(
  renameKeys({ items: "itemsBackToFront" }),
  z.object({ boards: z.array(boardSchema).max(400) }),
);
export type MoodState = z.infer<typeof moodSchema>;

export const pageKey = (room: string) => `${room}${PAGE_MARK}${newId()}`;

export function roomOf(b: { key: string; room?: string }) {
  return b.room || ROOM_IN_PAGE_KEY.exec(b.key)?.[1] || b.key;
}

export function roomPages(boards: Board[], room: string) {
  return boards.filter((b) => roomOf(b) === room);
}

export function projectPages(boards: Board[], rooms: string[]) {
  return rooms.filter((r) => r !== WHOLE_PROJECT).flatMap((r) => roomPages(boards, r));
}

const TITLE_WIDE = 0.92,
  TITLE_HALF = 0.54;

export function titleHeight(text: string, width: number) {
  const fontSizeFraction = TEXT_STYLES.title.sizePctOfBoardWidth / 100;
  const perLine = Math.max(1, Math.floor(width / (fontSizeFraction * 0.55)));
  const words = text.trim().split(/\s+/);
  let lines = 1,
    used = 0;
  for (const w of words) {
    const len = w.length + (used ? 1 : 0);
    if (used && used + len > perLine) {
      lines++;
      used = w.length;
    } else used += len;
  }
  return Math.min(0.3, Math.max(0.09, lines * fontSizeFraction * 1.2 * BOARD_RATIO + 0.02));
}

/** Nouvelle page vide d'une pièce, avec le titre de la pièce. */
export function blankPage(room: string, title: string, background = jeton("--couleur-ffffff")): Board {
  return {
    key: pageKey(room),
    room,
    background,
    itemsBackToFront: title
      ? [
          {
            id: newId(),
            kind: "text",
            x: 0.04,
            y: 0.05,
            w: TITLE_WIDE,
            h: titleHeight(title, TITLE_WIDE),
            text: title,
            style: "title",
            color: isDark(background) ? jeton("--couleur-ffffff") : jeton("--couleur-16181a"),
            align: "left",
          },
        ]
      : [],
  };
}

export function duplicatePage(b: Board): Board {
  const room = roomOf(b);
  return {
    ...b,
    key: pageKey(room),
    room,
    itemsBackToFront: b.itemsBackToFront.map((i) => ({ ...i, id: newId() })),
  };
}

/** Une autre fenêtre a enregistré depuis la lecture. Ne reporter que les
 * modifications locales, en gardant les deux pages si elles ont divergé. */
export function mergePages(base: Board[], local: Board[], remote: Board[]) {
  const before = new Map(base.map((b) => [b.key, b]));
  const here = new Set(local.map((b) => b.key));
  // Deux premières ouvertures créent chacune les mêmes éléments avec des
  // identifiants aléatoires. Comparer leur contenu dans l'ordre des calques.
  const content = (b?: Board) => b && JSON.stringify(
    boardSchema.parse(b),
    (key, value) => key === "id" ? undefined : value,
  );
  const copies = new Map<string, string>();
  let restored = false;
  const boards = remote.filter((b) => {
    if (here.has(b.key) || !before.has(b.key)) return true;
    if (content(b) === content(before.get(b.key))) return false;
    restored = true; // suppression locale, modification distante
    return true;
  });
  let after = -1;
  for (const b of local) {
    const index = boards.findIndex((other) => other.key === b.key);
    const original = content(before.get(b.key));
    const current = content(b);
    if (index >= 0) after = index;
    if (current === original) continue;
    if (index < 0) {
      if (original) restored = true; // modification locale, suppression distante
      boards.splice(++after, 0, b);
      continue;
    }
    const saved = content(boards[index]);
    if (saved === original || saved === current) {
      boards[index] = b;
    } else {
      const room = roomOf(b);
      const key = pageKey(room);
      copies.set(b.key, key);
      boards.splice(++after, 0, { ...b, key, room });
    }
  }
  return { boards, copies, restored };
}

export type PaletteItem = {
  src: string;
  alt: string;
  tag: "produit" | "alternative" | "option" | "ambiance" | "ajout" | "finition";
  maker?: string;
  color?: string;
  name?: string;
  reference?: string;
};

export type BoardSection = {
  key: string;
  title: string;
  photos: PaletteItem[];
  finishes: PaletteItem[];
};

export const FULL_CROP: Crop = { x: 0, y: 0, w: 1, h: 1 };

export function visibleCrop(crop: Crop | undefined, frame: number, source: number): Crop {
  const c = clampCrop(crop || FULL_CROP);
  const shown = (source * c.w) / c.h;
  if (!(frame > 0) || !(source > 0) || Math.abs(shown - frame) < 1e-3) return c;
  if (shown > frame) {
    const w = (c.h * frame) / source;
    return { ...c, x: c.x + (c.w - w) / 2, w };
  }
  const h = (c.w * source) / frame;
  return { ...c, y: c.y + (c.h - h) / 2, h };
}

export function clampCrop(c: Crop): Crop {
  const w = clamp(c.w, 0.02, 1),
    h = clamp(c.h, 0.02, 1);
  return { x: clamp(c.x, 0, 1 - w), y: clamp(c.y, 0, 1 - h), w, h };
}

export function cropBox(c: Crop) {
  return {
    left: (-c.x / c.w) * 100,
    top: (-c.y / c.h) * 100,
    width: 100 / c.w,
    height: 100 / c.h,
  };
}

export function sourceRatio(item: PhotoItem | MaterialItem) {
  if (item.kind === "material" || !item.crop) return item.ratio;
  return (item.ratio * item.crop.h) / item.crop.w;
}

export function frameRatio(item: { w: number; h: number }) {
  return (item.w * BOARD_RATIO) / item.h;
}

export function replacePhoto<T extends PhotoItem | MaterialItem>(
  item: T,
  next: { src: string; ratio: number; alt?: string; name?: string; maker?: string; reference?: string },
): T {
  const frame = frameRatio(item);
  const crop = visibleCrop(FULL_CROP, frame, next.ratio);
  const whole = Math.abs(crop.w - 1) < 1e-3 && Math.abs(crop.h - 1) < 1e-3;
  if (item.kind === "photo")
    return {
      ...item,
      src: next.src,
      alt: next.alt ?? item.alt,
      ratio: frame,
      crop: whole ? undefined : crop,
    };
  // Matière de la bibliothèque : sa légende remplace l'ancienne ; une photo
  // importée garde la légende saisie.
  const caption: Caption = {};
  if (next.name !== undefined) {
    caption.name = next.name;
    caption.maker = next.maker ?? "";
    caption.reference = next.reference ?? "";
  }
  return {
    ...item,
    src: next.src,
    ratio: next.ratio,
    ...caption,
    crop: undefined,
  };
}

export function applyCrop<T extends PhotoItem | MaterialItem>(item: T, crop: Crop): T {
  const c = clampCrop(crop);
  const whole = c.w > 0.999 && c.h > 0.999;
  if (item.kind === "material") return { ...item, crop: whole ? undefined : c };
  const source = sourceRatio(item);
  const ratio = (source * c.w) / c.h;
  let w = item.w,
    h = photoHeight(w, ratio);
  if (h > 1) {
    h = 1;
    w = (h * ratio) / BOARD_RATIO;
  }
  return keepInside({
    ...item,
    ratio,
    crop: whole ? undefined : c,
    x: item.x + (item.w - w) / 2,
    y: item.y + (item.h - h) / 2,
    w,
    h,
  });
}

export function photoHeight(w: number, ratio: number) {
  return (w * BOARD_RATIO) / ratio;
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

export function keepInside<T extends BoardItem>(item: T): T {
  return {
    ...item,
    x: clamp(item.x, -item.w * 0.75, 1 - item.w * 0.25),
    y: clamp(item.y, -item.h * 0.75, 1 - item.h * 0.25),
  };
}

export function resize<T extends BoardItem>(item: T, w: number, h: number): T {
  const width = clamp(w, 0.04, 1.2);
  if (item.kind === "photo") {
    const height = photoHeight(width, item.ratio);
    if (height > 1.2) {
      const fit = (1.2 * item.ratio) / BOARD_RATIO;
      return { ...item, w: fit, h: 1.2 };
    }
    return { ...item, w: width, h: height };
  }
  return { ...item, w: width, h: clamp(h, 0.04, 1.2) };
}

export function stepSize<T extends BoardItem>(item: T, factor: number): T {
  const next = resize(item, item.w * factor, item.h * factor);
  return keepInside({
    ...next,
    x: item.x + (item.w - next.w) / 2,
    y: item.y + (item.h - next.h) / 2,
  });
}

export const GRID = 0.05;
export function snapToGrid<T extends BoardItem>(item: T, step = GRID): T {
  const snap = (v: number) => Math.round(v / step) * step;
  return keepInside({ ...item, x: snap(item.x), y: snap(item.y) });
}

let counter = 0;
export function newId() {
  counter = (counter + 1) % 1000;
  return `m${Date.now().toString(36)}${counter.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function autoLayout(
  key: string,
  title: string,
  subtitle: string,
  photos: { src: string; alt: string; ratio: number }[],
  background = jeton("--couleur-ffffff"),
  extras: BoardItem[] = [],
): Board {
  const dark = isDark(background);
  const ink = dark ? jeton("--couleur-ffffff") : jeton("--couleur-16181a");
  const sideTexts = extras.some((i) => i.kind === "text");
  const titleW = sideTexts ? TITLE_HALF : TITLE_WIDE,
    titleH = titleHeight(title, titleW),
    subtitleY = 0.05 + titleH;
  const items: BoardItem[] = [
    {
      id: newId(),
      kind: "text",
      x: 0.04,
      y: 0.05,
      w: titleW,
      h: titleH,
      text: title,
      style: "title",
      color: ink,
      align: "left",
    },
  ];
  if (subtitle)
    items.push({
      id: newId(),
      kind: "text",
      x: 0.04,
      y: subtitleY,
      w: titleW,
      h: 0.06,
      text: subtitle,
      style: "small",
      color: dark ? jeton("--couleur-d6d3cc") : jeton("--couleur-5f5d58"),
      align: "left",
    });
  let textY = 0.05;
  for (const t of extras.filter((i) => i.kind === "text")) {
    const w = Math.min(t.w, 0.38),
      h = Math.min(t.h, 0.16);
    items.push({ ...t, x: 0.96 - w, y: textY, w, h });
    textY = Math.min(textY + h + 0.01, 0.2);
  }
  const swatches = extras.filter((i) => i.kind === "material" || i.kind === "color");
  const gap = 0.015;
  let bottom = 0.96;
  if (swatches.length) {
    const w = Math.min(0.1, (0.92 - gap * (swatches.length - 1)) / swatches.length),
      h = w * BOARD_RATIO;
    bottom = 0.96 - h - gap * BOARD_RATIO;
    swatches.forEach((it, i) =>
      items.push({ ...it, x: 0.04 + i * (w + gap), y: 0.96 - h, w, h }),
    );
  }
  const own = extras.filter((i): i is PhotoItem => i.kind === "photo");
  const list: { src: string; alt: string; ratio: number; id?: string }[] = [
    ...photos.slice(0, 12),
    ...own,
  ];
  if (list.length) {
    const top = Math.max(0.24, subtitleY + (subtitle ? 0.1 : 0.04)),
      left = 0.04,
      width = 0.92,
      height = bottom - top;
    const cols = Math.min(
      list.length,
      list.length <= 3 ? list.length : list.length <= 8 ? 4 : 6,
    );
    const rows = Math.ceil(list.length / cols);
    const cellW = (width - gap * (cols - 1)) / cols;
    const cellH = (height - gap * BOARD_RATIO * (rows - 1)) / rows;
    list.forEach((p, i) => {
      const col = i % cols,
        row = Math.floor(i / cols);
      let w = cellW,
        h = photoHeight(w, p.ratio);
      if (h > cellH) {
        h = cellH;
        w = (h * p.ratio) / BOARD_RATIO;
      }
      items.push({
        id: p.id || newId(),
        kind: "photo",
        src: p.src,
        alt: p.alt,
        ratio: p.ratio,
        x: left + col * (cellW + gap) + (cellW - w) / 2,
        y: top + row * (cellH + gap * BOARD_RATIO) + (cellH - h) / 2,
        w,
        h,
      });
    });
  }
  return { key, background, itemsBackToFront: items };
}

/**
 * Place pour un nouvel élément : la première, de haut en bas puis de gauche à
 * droite, qui ne recouvre rien (audit du 07/12/2026 : les matières ajoutées
 * s'empilaient au centre). Planche pleine : là où il recouvre le moins.
 */
/** Légende d'une pièce du mood board : chaque champ est facultatif. */
type Caption = { name?: string; maker?: string; reference?: string };

/** Coin haut gauche d'une pièce posée, en fraction de la planche. */
export type Spot = { x: number; y: number };

export function freeSpot(
  items: { x: number; y: number; w: number; h: number }[],
  w: number,
  h: number,
): Spot {
  const m = 0.01;
  const covered = (x: number, y: number) =>
    items.reduce((n, i) => {
      const dx = Math.min(x + w + m, i.x + i.w) - Math.max(x - m, i.x),
        dy = Math.min(y + h + m, i.y + i.h) - Math.max(y - m, i.y);
      return dx > 0 && dy > 0 ? n + dx * dy : n;
    }, 0);
  let best = { x: 0.5 - w / 2, y: 0.5 - h / 2 },
    least = Infinity;
  for (let y = 0.04; y + h <= 0.97; y += 0.02)
    for (let x = 0.04; x + w <= 0.97; x += 0.01) {
      const c = covered(x, y);
      if (c === 0) return { x, y };
      if (c < least - 1e-9) {
        least = c;
        best = { x, y };
      }
    }
  return best;
}

export function isDark(hexColor: string) {
  const n = parseInt(hexColor.slice(1), 16);
  const r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

export function sized(src: string, width: number) {
  if (!src.startsWith('https://cdn.shopify.com/')) return src;
  try {
    const u = new URL(src);
    u.searchParams.set("width", String(width));
    return u.toString();
  } catch {
    return src;
  }
}

export function fileName(...parts: string[]) {
  return (
    parts
      .filter(Boolean)
      .join(" ")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^\w .-]+/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "mood-board"
  );
}

/**
 * Photo ajoutée par l'architecte (`upload:<id>`) ou matière de la
 * bibliothèque (`library:<id>`) : l'identifiant derrière le préfixe. Null pour
 * une adresse (CDN Shopify, texture, SVG de démonstration).
 */
export function sourceRef(src: string): { kind: "upload" | "library"; id: string } | null {
  if (src.startsWith("upload:")) return { kind: "upload", id: src.slice("upload:".length) };
  if (src.startsWith("library:")) return { kind: "library", id: src.slice("library:".length) };
  return null;
}

/** Identifiant d'une photo ajoutée par l'architecte, sinon null. */
export const uploadId = (src: string) => (src.startsWith("upload:") ? src.slice("upload:".length) : null);

/** Identifiant d'une matière de la bibliothèque, sinon null. */
export const libraryId = (src: string) => (src.startsWith("library:") ? src.slice("library:".length) : null);

/** Image d'une photo ajoutée ou d'une matière, servie par l'outil ; null pour une adresse. */
export function boardImagePath(quoteId: number, src: string, libraryWidth: number) {
  const ref = sourceRef(src);
  if (ref?.kind === "upload") return `/app/quotes/${quoteId}/moodboard/image/${ref.id}`;
  if (ref?.kind === "library") return `/app/matieres/image/${ref.id}?w=${libraryWidth}`;
  return null;
}
