/**
 * Carnet libre (Cyril, 10/12/2026) : des pages blanches où l'on écrit, dessine
 * au doigt ou au stylet et pose des photos. Un carnet naît sans projet et se
 * rattache plus tard à un devis, ou jamais. Règles communes au navigateur et
 * au serveur.
 */
import { rawText, type FormValue } from "./form-value";
import { decodeJson, type JsonInput } from "./json-tree";
import { z } from "zod";
import { PAGE_W, PAGE_H, TITLE_MAX } from "./carnet-card";
export { PAGE_W, PAGE_H, TITLE_MAX, displayTitle, updatedLabel } from "./carnet-card";

export const MAX_PAGES = 200;
export const MAX_FILES = 300;
/** Une page enregistrée tient dans une requête Vercel (4,5 Mo), avec de la marge. */
export const PAGE_MAX_CHARS = 2_500_000;
export const TEXT_MAX = 5_000;

export const PAPERS = [
  { value: "blank", label: "Blanc" },
  { value: "lines", label: "Lignes" },
  { value: "grid", label: "Quadrillé" },
  { value: "dots", label: "Points" },
] as const;
export type Paper = (typeof PAPERS)[number]["value"];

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
  pts: z.array(num).min(3).max(30_000).refine((p) => p.length % 3 === 0),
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
// Garder les propriétés natives (liaisons, flèches, groupes, etc.). Seules
// les références des photos sont autorisées, les fichiers restent privés.
const boardElement = z.object({
  type: z.enum(["rectangle", "diamond", "ellipse", "text", "line", "arrow", "freedraw", "image", "frame", "magicframe", "embeddable"]),
  id: z.string().min(1).max(128),
  x: num, y: num, width: num, height: num,
  fileId: id.regex(/^[a-zA-Z0-9_-]+$/).nullable().optional(),
  link: z.string().max(4096).refine((value) => /^(?:https?:\/\/|mailto:|#|\/(?!\/))/i.test(value)).nullable().optional(),
}).catchall(z.json()).refine((e) => e.type !== "image" || !!e.fileId);

const scene = z.object({
  elements: z.array(boardElement).max(5_000),
  viewBackgroundColor: z.string().regex(/^#[0-9a-f]{3,8}$/i),
  gridModeEnabled: z.boolean(),
  preview: z.string().max(180_000).regex(/^data:image\/(?:webp|png);base64,[a-zA-Z0-9+/]+=*$/).optional(),
});

export const pageSchema = z.object({
  v: z.literal(1),
  paper: z.enum(["blank", "lines", "grid", "dots"]),
  items: z.array(item).max(5_000),
  scene: scene.optional(),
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

/** Photos posées sur une page. */
export function photoIds(page: PageContent) {
  if (page.scene) return page.scene.elements.flatMap((e) => e.type === "image" && e.fileId ? [e.fileId] : []);
  return page.items.flatMap((i) => (i.t === "photo" ? [i.file] : []));
}

export const isBlank = (page: PageContent) => (page.scene?.elements ?? page.items).length === 0;

export const cleanTitle = (t: FormValue | JsonInput) =>
  String(t ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TITLE_MAX);

export const round1 = (v: number) => Math.round(v * 10) / 10;

export function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}
