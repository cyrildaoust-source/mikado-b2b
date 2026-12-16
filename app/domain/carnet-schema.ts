import { rawText, type FormValue } from "./form-value";
import { decodeJson, type JsonInput } from "./json-tree";
import { z } from "zod";
import {
  PAGE_W, PAGE_MAX_ITEMS, PHOTO_MIN, PHOTO_MAX_W, PHOTO_MAX_H, STROKE_MAX_POINTS, TEXT_MAX, emptyPage,
} from "./carnet";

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
  elements: z.array(boardElement).max(PAGE_MAX_ITEMS),
  viewBackgroundColor: z.string().regex(/^#[0-9a-f]{3,8}$/i),
  gridModeEnabled: z.boolean(),
  preview: z.string().max(180_000).regex(/^data:image\/(?:webp|png);base64,[a-zA-Z0-9+/]+=*$/).optional(),
});

export const pageSchema = z.object({
  v: z.literal(1),
  paper: z.enum(["blank", "lines", "grid", "dots"]),
  items: z.array(item).max(PAGE_MAX_ITEMS),
  scene: scene.optional(),
});

export type InkItem = z.infer<typeof ink>;
export type TextItem = z.infer<typeof text>;
export type PhotoItem = z.infer<typeof photo>;
export type Item = z.infer<typeof item>;
export type PageContent = z.infer<typeof pageSchema>;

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
