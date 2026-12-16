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
import { PAGE_W, PAGE_H, TITLE_MAX, inkRadius } from "./carnet-card";
export { PAGE_W, PAGE_H, TITLE_MAX, displayTitle, updatedLabel } from "./carnet-card";

export const MAX_PAGES = 200;
export const MAX_FILES = 300;
export const PAGE_MAX_ITEMS = 5_000;
export const STROKE_MAX_POINTS = 10_000;
/** Une page enregistrée tient dans une requête Vercel (4,5 Mo), avec de la marge. */
export const PAGE_MAX_CHARS = 2_500_000;
export const TEXT_MAX = 5_000;
const PHOTO_MIN = 20;
const PHOTO_MAX_W = 4 * PAGE_W;
const PHOTO_MAX_H = 4 * PAGE_H;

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
  w: num.min(PHOTO_MIN).max(PHOTO_MAX_W),
  h: num.min(PHOTO_MIN).max(PHOTO_MAX_H),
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

export const cleanTitle = (t: FormValue | JsonInput) =>
  String(t ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TITLE_MAX);

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax,
    dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Deux segments se touchent s'ils se croisent ou si l'une de leurs
// extrémités est assez proche de l'autre segment, même à grande vitesse.
function side(ax: number, ay: number, bx: number, by: number, x: number, y: number) {
  return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
}

export function inkHit(item: InkItem, x: number, y: number, radius: number, fromX = x, fromY = y) {
  const p = item.pts;
  if (p.length === 3) return segmentDistance(p[0], p[1], fromX, fromY, x, y) <= radius + inkRadius(item, p[2]);
  for (let i = 3; i < p.length; i += 3) {
    const ax = p[i - 3], ay = p[i - 2], bx = p[i], by = p[i + 1];
    const r = radius + inkRadius(item, Math.max(p[i - 1], p[i + 2]));
    if (segmentDistance(x, y, ax, ay, bx, by) <= r) return true;
    if (x === fromX && y === fromY) continue;
    if (segmentDistance(fromX, fromY, ax, ay, bx, by) <= r ||
        segmentDistance(ax, ay, fromX, fromY, x, y) <= r ||
        segmentDistance(bx, by, fromX, fromY, x, y) <= r) return true;
    if (side(ax, ay, bx, by, fromX, fromY) * side(ax, ay, bx, by, x, y) < 0 &&
        side(fromX, fromY, x, y, ax, ay) * side(fromX, fromY, x, y, bx, by) < 0) return true;
  }
  return false;
}

export { inkBounds } from "./carnet-card";

export function moveItem<T extends Item>(item: T, dx: number, dy: number): T {
  if (item.t === "ink")
    return { ...item, pts: item.pts.map((v, i) => (i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)) };
  return { ...item, x: item.x + dx, y: item.y + dy };
}

export const round1 = (v: number) => Math.round(v * 10) / 10;
export const round2 = (v: number) => Math.round(v * 100) / 100;

/** Sur un panorama, la hauteur limite la réduction. Sur un plan vertical,
 * elle limite aussi l'agrandissement. Garder une seule échelle pour les deux axes. */
export function photoSize(width: number, height: number, requestedWidth: number) {
  const ratio = Math.min(PHOTO_MAX_H / PHOTO_MIN, Math.max(PHOTO_MIN / PHOTO_MAX_W, height / Math.max(1, width)));
  const min = Math.max(PHOTO_MIN, PHOTO_MIN / ratio);
  const max = Math.min(PHOTO_MAX_W, PHOTO_MAX_H / ratio);
  const w = Math.min(max, Math.max(min, requestedWidth));

  return { w: round1(w), h: round1(w * ratio) };
}

/** Récupérer aussi les brouillons écrits avant que les outils respectent les limites du serveur. */
export function restoreDraftItem(item: Item): Item {
  if (item.t === "ink") return finishStroke(item);

  if (item.t !== "photo" || photo.safeParse(item).success) return item;

  return { ...item, ...photoSize(item.w, item.h, item.w) };
}

export function placePhoto(width: number, height: number, index = 0) {
  const desired = Math.min(600, PAGE_W - 120, PAGE_H * 0.6 * width / Math.max(1, height));
  const { w, h } = photoSize(width, height, desired);
  const shift = (index % 5) * 40;

  return { x: round1((PAGE_W - w) / 2 + shift), y: round1(120 + shift), w, h };
}

export function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
