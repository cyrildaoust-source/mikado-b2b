/**
 * Carnet libre (Cyril, 10/12/2026) : des pages blanches où l'on écrit, dessine
 * au doigt ou au stylet et pose des photos. Un carnet naît sans projet et se
 * rattache plus tard à un devis, ou jamais. Règles communes au navigateur et
 * au serveur.
 */
import { rawText, type FormValue } from "./form-value";
import { decodeJson, type JsonInput } from "./json-tree";
import { z } from "zod";
import { jeton } from "../design/jetons";

export const PAGE_W = 1000;
export const PAGE_H = 1414;

export const MAX_PAGES = 200;
export const MAX_FILES = 300;
export const PAGE_MAX_ITEMS = 5_000;
export const STROKE_MAX_POINTS = 10_000;
/** Une page enregistrée tient dans une requête Vercel (4,5 Mo), avec de la marge. */
export const PAGE_MAX_CHARS = 2_500_000;
export const TITLE_MAX = 120;
export const TEXT_MAX = 5_000;

export const PAPERS = [
  { value: "blank", label: "Blanc" },
  { value: "lines", label: "Lignes" },
  { value: "grid", label: "Quadrillé" },
  { value: "dots", label: "Points" },
] as const;
export type Paper = (typeof PAPERS)[number]["value"];

export const PEN_COLORS = [
  { value: jeton("--couleur-1d1d1f"), label: "Noir" },
  { value: jeton("--mikado"), label: "Bleu" },
  { value: jeton("--couleur-b42318"), label: "Rouge" },
  { value: jeton("--couleur-2e6b3a"), label: "Vert" },
] as const;
export const MARKER_COLORS = [
  { value: jeton("--couleur-ffd84d"), label: "Jaune" },
  { value: jeton("--couleur-8fe3a0"), label: "Vert" },
  { value: jeton("--couleur-ff9ecb"), label: "Rose" },
  { value: jeton("--mikado-clair"), label: "Bleu" },
] as const;
export const PEN_SIZES = [3, 5, 9] as const;
export const MARKER_SIZES = [16, 26, 40] as const;
export const TEXT_SIZES = [20, 28, 40] as const;

const num = z.number().finite();
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const id = z.string().min(1).max(40);

const ink = z.object({
  t: z.literal("ink"),
  id,
  tool: z.enum(["pen", "marker"]),
  color,
  size: num.min(1).max(80),
  pr: z.boolean().optional(),
  pts: z.array(num).min(3).max(3 * STROKE_MAX_POINTS).refine((p) => p.length % 3 === 0),
});
const text = z.object({
  t: z.literal("text"),
  id,
  x: num,
  y: num,
  w: num.min(40).max(PAGE_W),
  text: z.string().max(TEXT_MAX),
  size: num.min(8).max(120),
  color,
});
const photo = z.object({
  t: z.literal("photo"),
  id,
  file: id,
  x: num,
  y: num,
  w: num.min(20).max(4 * PAGE_W),
  h: num.min(20).max(4 * PAGE_H),
});
const item = z.discriminatedUnion("t", [ink, text, photo]);
export const pageSchema = z.object({
  v: z.literal(1),
  paper: z.enum(["blank", "lines", "grid", "dots"]),
  items: z.array(item).max(PAGE_MAX_ITEMS),
});

export type InkItem = z.infer<typeof ink>;
export type TextItem = z.infer<typeof text>;
export type PhotoItem = z.infer<typeof photo>;
export type Item = z.infer<typeof item>;
export type PageContent = z.infer<typeof pageSchema>;

export const emptyPage = (paper: Paper = "blank"): PageContent => ({ v: 1, paper, items: [] });

export function readPage(raw: string): PageContent {
  if (!raw) return emptyPage();
  try {
    const parsed = pageSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : emptyPage();
  } catch {
    return emptyPage();
  }
}

/** Page envoyée par le navigateur : refusée si elle n'est pas conforme. */
export function parsePage(raw: FormValue | JsonInput): PageContent {
  const text = rawText(raw);
  const parsed = pageSchema.safeParse(text === null ? raw : decodeJson(text));
  if (!parsed.success) throw Error("Page illisible : rechargez le carnet.");
  return parsed.data;
}

/** Un très long trait reste un seul geste. Garder les extrémités et la
 * pression de chaque point retenu dans la limite acceptée par le serveur. */
export function finishStroke(stroke: InkItem): InkItem {
  const count = stroke.pts.length / 3;

  if (count <= STROKE_MAX_POINTS) return stroke;
  const pts: number[] = [];

  for (let i = 0; i < STROKE_MAX_POINTS; i++) {
    const k = 3 * Math.round(i * (count - 1) / (STROKE_MAX_POINTS - 1));
    pts.push(stroke.pts[k], stroke.pts[k + 1], stroke.pts[k + 2]);
  }

  return { ...stroke, pts };
}

/** Même limite avant l'historique local et avant l'écriture en base. */
export function encodePage(page: PageContent): string | null {
  if (page.items.length > PAGE_MAX_ITEMS) return null;
  const json = JSON.stringify(page);

  return json.length > PAGE_MAX_CHARS ? null : json;
}

/** Photos posées sur une page. */
export function photoIds(page: PageContent) {
  return page.items.flatMap((i) => (i.t === "photo" ? [i.file] : []));
}

export const isBlank = (page: PageContent) => page.items.length === 0;

export function displayTitle(title: string, createdAt: Date | string) {
  if (title.trim()) return title.trim();
  const d = new Intl.DateTimeFormat("fr-BE", {
    timeZone: "Europe/Brussels",
    day: "numeric",
    month: "long",
  }).format(new Date(createdAt));
  return `Note du ${d}`;
}

export const cleanTitle = (t: FormValue | JsonInput) =>
  String(t ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TITLE_MAX);

export function updatedLabel(date: Date | string, now: Date) {
  const d = new Date(date);
  const minutes = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const zone = "Europe/Brussels";
  const day = (x: Date) =>
    new Intl.DateTimeFormat("fr-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  if (day(d) === day(now))
    return `aujourd'hui, ${new Intl.DateTimeFormat("fr-BE", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(d)}`;
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return "hier";
  return new Intl.DateTimeFormat("fr-BE", {
    timeZone: zone,
    day: "numeric",
    month: "long",
    year: day(d).slice(0, 4) === day(now).slice(0, 4) ? undefined : "numeric",
  }).format(d);
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax,
    dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function inkHit(item: InkItem, x: number, y: number, radius: number) {
  const r = radius + item.size / 2;
  const p = item.pts;
  if (p.length === 3) return Math.hypot(x - p[0], y - p[1]) <= r;
  for (let i = 3; i < p.length; i += 3)
    if (segmentDistance(x, y, p[i - 3], p[i - 2], p[i], p[i + 1]) <= r) return true;
  return false;
}

export function inkBounds(item: InkItem) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < item.pts.length; i += 3) {
    x0 = Math.min(x0, item.pts[i]);
    y0 = Math.min(y0, item.pts[i + 1]);
    x1 = Math.max(x1, item.pts[i]);
    y1 = Math.max(y1, item.pts[i + 1]);
  }
  const m = item.size / 2;
  return { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m };
}

export function moveItem<T extends Item>(item: T, dx: number, dy: number): T {
  if (item.t === "ink")
    return { ...item, pts: item.pts.map((v, i) => (i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)) };
  return { ...item, x: item.x + dx, y: item.y + dy };
}

export const round1 = (v: number) => Math.round(v * 10) / 10;
export const round2 = (v: number) => Math.round(v * 100) / 100;

export function placePhoto(width: number, height: number, index = 0) {
  const ratio = height / Math.max(1, width);
  let w = Math.min(600, PAGE_W - 120);
  let h = w * ratio;
  if (h > PAGE_H * 0.6) {
    h = PAGE_H * 0.6;
    w = h / ratio;
  }
  const shift = (index % 5) * 40;
  return { x: round1((PAGE_W - w) / 2 + shift), y: round1(120 + shift), w: round1(w), h: round1(h) };
}

export function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
