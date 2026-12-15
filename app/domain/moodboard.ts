import { z } from "zod";
import { TEXTURE_SOURCE } from "./materials";
import { LIBRARY_SOURCE } from "./library";
import { jeton } from "../design/jetons";

/** Photos ajoutées par l'architecte, par devis (mood board ; le carnet y en verse). */
export const MAX_UPLOADS = 60;

/*
 * Mood board d'un devis : une planche par pièce (et une pour tout le projet
 * quand il y a plusieurs pièces). La planche est au format 16:9, celui d'une
 * diapositive PowerPoint. Positions et tailles sont des fractions de la
 * planche (0 à 1) : l'écran, le PDF, l'image et le PowerPoint en découlent.
 */

/** Format de la planche : 16:9. */
export const BOARD_RATIO = 16 / 9;
/** Planche entière (toutes les pièces). */
export const WHOLE_PROJECT = "projet";

export const BACKGROUNDS = [
  { value: jeton("--couleur-ffffff"), label: "Blanc" },
  { value: jeton("--couleur-f4f1ea"), label: "Lin" },
  { value: jeton("--couleur-e9e3d8"), label: "Sable" },
  { value: jeton("--couleur-2b2e31"), label: "Anthracite" },
] as const;

export const TEXT_STYLES = {
  // Taille en pourcentage de la largeur de la planche (unité cqw à l'écran).
  title: { label: "Titre", size: 3.2, weight: 400 },
  body: { label: "Texte", size: 1.5, weight: 400 },
  small: { label: "Légende", size: 1.1, weight: 400 },
} as const;
export type TextStyle = keyof typeof TEXT_STYLES;

const fraction = z.number().min(-1).max(2);
const size = z.number().min(0.02).max(1.5);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);

/** Photo : catalogue Shopify, démonstration, ajout de l'architecte, texture CC0 ou bibliothèque Mikado. */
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

/**
 * Recadrage non destructif : la partie de la photo d'origine montrée dans le
 * cadre, en fractions de la photo (0 à 1). La photo d'origine reste entière.
 */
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
    /** Largeur / hauteur du cadre (de la partie recadrée s'il y en a une). */
    ratio: z.number().min(0.1).max(10),
    alt: z.string().max(250).default(""),
    crop: cropSchema.optional(),
  }),
  z.object({
    ...base,
    kind: z.literal("text"),
    text: z.string().max(2000),
    style: z.enum(["title", "body", "small"]).default("body"),
    color: hex.default(jeton("--couleur-16181a")),
    align: z.enum(["left", "center", "right"]).default("left"),
  }),
  // Échantillon de matière : photo recadrée en carré, nom, éditeur, référence.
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

/** Légende d'un échantillon : « Kvadrat · Hallingdal 65 – 130 ». */
export function materialCaption(m: { maker: string; reference: string }) {
  return [m.maker, m.reference].filter(Boolean).join(" · ");
}

export const boardSchema = z.object({
  /**
   * Page : sectionId de la pièce pour sa première page, « sectionId#pxxx »
   * pour les suivantes (Cyril, 09/12/2026 : plusieurs pages par pièce).
   */
  key: z.string().min(1).max(100),
  /** Pièce de la page, quand ce n'est pas sa première page. */
  room: z.string().min(1).max(100).optional(),
  background: hex.default(jeton("--couleur-ffffff")),
  // Ordre = superposition : le dernier est au premier plan.
  items: z.array(itemSchema).max(80),
});
export type Board = z.infer<typeof boardSchema>;

export const moodSchema = z.object({
  boards: z.array(boardSchema).max(400),
});
export type MoodState = z.infer<typeof moodSchema>;

/** Clé d'une page ajoutée à une pièce. */
export const pageKey = (room: string) => `${room}#p${newId()}`;

/**
 * Pièce d'une page. La clé suffit : une page enregistrée par une version
 * plus ancienne de l'outil, qui ne connaît pas `room`, reste dans sa pièce.
 */
export function roomOf(b: { key: string; room?: string }) {
  return b.room || /^(.*)#p[a-z0-9]+$/.exec(b.key)?.[1] || b.key;
}

/** Pages d'une pièce, dans l'ordre : la première, puis les ajoutées. */
export function roomPages(boards: Board[], room: string) {
  return boards.filter((b) => roomOf(b) === room);
}

/**
 * Toutes les pages du projet, pièce après pièce dans l'ordre du devis.
 * L'ancienne planche « Tout le projet » n'en fait plus partie : la vue
 * d'ensemble montre les pages des pièces.
 */
export function projectPages(boards: Board[], rooms: string[]) {
  return rooms.filter((r) => r !== WHOLE_PROJECT).flatMap((r) => roomPages(boards, r));
}

/** Largeur du titre d'une page : toute la page, ou la moitié gauche quand
 *  des textes ajoutés se rangent à sa droite. */
const TITLE_WIDE = 0.92,
  TITLE_HALF = 0.54;

/**
 * Hauteur du cadre d'un titre de page, en fraction de la hauteur de la planche,
 * d'après le nombre de lignes qu'il prend. Un cadre fixe d'une ligne laissait un
 * nom de pièce long passer sur la légende du dessous (« Grand salon côté jardin
 * avec cheminée et bibliothèque intégrée », 10/12/2026).
 */
export function titleHeight(text: string, width: number) {
  const em = TEXT_STYLES.title.size / 100; // taille du texte, en largeur de planche
  const perLine = Math.max(1, Math.floor(width / (em * 0.55)));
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
  // Hauteur de ligne 1,2 em, ramenée à la hauteur de la planche (16:9).
  return Math.min(0.3, Math.max(0.09, lines * em * 1.2 * BOARD_RATIO + 0.02));
}

/** Nouvelle page vide d'une pièce, avec le titre de la pièce. */
export function blankPage(room: string, title: string, background = jeton("--couleur-ffffff")): Board {
  return {
    key: pageKey(room),
    room,
    background,
    items: title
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

/** Copie d'une page : mêmes éléments, nouveaux identifiants. */
export function duplicatePage(b: Board): Board {
  const room = roomOf(b);
  return {
    ...b,
    key: pageKey(room),
    room,
    items: b.items.map((i) => ({ ...i, id: newId() })),
  };
}

/** Une photo proposée dans la colonne de gauche. */
export type PaletteItem = {
  src: string;
  alt: string;
  /** Produit du devis (« produit »), alternative, option ou photo d'ambiance. */
  tag: "produit" | "alternative" | "option" | "ambiance" | "ajout" | "finition";
  /** Finition Shopify : éditeur et couleur de pastille quand il n'y a pas de photo. */
  maker?: string;
  color?: string;
  /** Matière de la bibliothèque : collection et coloris, repris dans la légende. */
  name?: string;
  reference?: string;
};

export type BoardSection = {
  key: string;
  title: string;
  photos: PaletteItem[];
  /** Finitions des produits (pastilles Shopify : tissus, bois, couleurs). */
  finishes: PaletteItem[];
};

/** Recadrage entier : toute la photo. */
export const FULL_CROP: Crop = { x: 0, y: 0, w: 1, h: 1 };

/**
 * Partie de la photo d'origine affichée dans un cadre : le recadrage choisi,
 * réduit au centre s'il le faut pour couvrir le cadre sans déformer la photo
 * (un échantillon garde son cadre quand on l'étire).
 * frame : largeur / hauteur du cadre ; source : largeur / hauteur de la photo.
 */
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

/** Recadrage ramené dans la photo. */
export function clampCrop(c: Crop): Crop {
  const w = clamp(c.w, 0.02, 1),
    h = clamp(c.h, 0.02, 1);
  return { x: clamp(c.x, 0, 1 - w), y: clamp(c.y, 0, 1 - h), w, h };
}

/**
 * Boîte de l'image d'origine dans le cadre, en pour cent du cadre : l'image
 * entière est posée plus grande que le cadre, qui n'en montre que la partie
 * recadrée. Écran, PDF et image HD l'utilisent.
 */
export function cropBox(c: Crop) {
  return {
    left: (-c.x / c.w) * 100,
    top: (-c.y / c.h) * 100,
    width: 100 / c.w,
    height: 100 / c.h,
  };
}

/** Proportions de la photo d'origine d'un élément (le cadre d'une photo recadrée est plus étroit). */
export function sourceRatio(item: PhotoItem | MaterialItem) {
  if (item.kind === "material" || !item.crop) return item.ratio;
  return (item.ratio * item.crop.h) / item.crop.w;
}

/** Largeur / hauteur d'un cadre posé sur la planche. */
export function frameRatio(item: { w: number; h: number }) {
  return (item.w * BOARD_RATIO) / item.h;
}

/**
 * Remplace la photo d'un cadre en gardant sa place et sa taille : la nouvelle
 * photo est recadrée au centre pour remplir le même cadre.
 */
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

/**
 * Applique un recadrage : le cadre d'une photo prend les proportions de la
 * partie gardée, à largeur égale ; celui d'un échantillon ne change pas.
 */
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

/** Hauteur (fraction de la planche) d'une photo de largeur w et de proportion ratio. */
export function photoHeight(w: number, ratio: number) {
  return (w * BOARD_RATIO) / ratio;
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/** Garde un élément dans la planche : au moins un quart visible. */
export function keepInside<T extends BoardItem>(item: T): T {
  return {
    ...item,
    x: clamp(item.x, -item.w * 0.75, 1 - item.w * 0.25),
    y: clamp(item.y, -item.h * 0.75, 1 - item.h * 0.25),
  };
}

/** Redimensionne : une photo garde ses proportions. */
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

/**
 * Constat 20 : réglage au doigt sans geste fin. Taille par pas, depuis le
 * centre de l'élément, et alignement sur une grille de 5 % de la planche.
 */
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

/**
 * Première disposition d'une planche : le titre en haut à gauche, les photos
 * en grille sous le titre, toutes visibles. La planche se modifie ensuite à la
 * main ; « Disposer automatiquement » refait cette mise en page en gardant les
 * ajouts de l'architecte (audit du 07/12/2026 : ils disparaissaient) : ses
 * photos rejoignent la grille, ses matières et couleurs forment une rangée
 * d'échantillons en bas, ses textes se rangent à droite du titre.
 */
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
  // Textes ajoutés : en colonne à droite du titre, à leur taille.
  let textY = 0.05;
  for (const t of extras.filter((i) => i.kind === "text")) {
    const w = Math.min(t.w, 0.38),
      h = Math.min(t.h, 0.16);
    items.push({ ...t, x: 0.96 - w, y: textY, w, h });
    textY = Math.min(textY + h + 0.01, 0.2);
  }
  // Échantillons ajoutés (matières, couleurs) : une rangée en bas.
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
  // Photos des produits (12 au plus), puis celles ajoutées, toutes gardées.
  const own = extras.filter((i): i is PhotoItem => i.kind === "photo");
  const list: { src: string; alt: string; ratio: number; id?: string }[] = [
    ...photos.slice(0, 12),
    ...own,
  ];
  if (list.length) {
    // Zone des photos : sous le titre, au-dessus des échantillons, marges de 4 %.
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
      // La photo entre entière dans sa case, centrée.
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
  return { key, background, items };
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

/** Photo Shopify à la taille voulue (le CDN redimensionne). */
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

/** Nom de fichier sûr : « D2026-014 mood board Salon ». */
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
