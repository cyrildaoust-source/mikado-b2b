import { z } from "zod";
import { renameKeys } from "./legacy-keys";
import { TEXTURE_SOURCE } from "./materials";
import { LIBRARY_SOURCE } from "./library";
import { jeton } from "../design/jetons";
import { MAX_BOARD_TEXT } from "./moodboard";

const fraction = z.number().min(-1).max(2);
const size = z.number().min(0.02).max(1.5);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);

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

export const boardSchema = z.object({
  key: pageKeySchema,
  room: z.string().min(1).max(100).optional(),
  background: hex.default(jeton("--couleur-ffffff")),
  // Ordre = superposition : le dernier est au premier plan.
  itemsBackToFront: z.array(itemSchema).max(80),
});
export type Board = z.infer<typeof boardSchema>;

export const moodSchema = z.preprocess(
  renameKeys({ items: "itemsBackToFront" }),
  z.object({ boards: z.array(boardSchema).max(400) }),
);
export type MoodState = z.infer<typeof moodSchema>;

export const uploadSchema = z.object({ id: z.string(), name: z.string(), width: z.number(), height: z.number() });
export type Upload = z.infer<typeof uploadSchema>;
