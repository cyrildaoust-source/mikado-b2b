import { z } from "zod";
import type { NotebookFileView } from "../../services/carnets.server";

/** Fichier renvoyé par l'API après un envoi. */
export const fileSchema = z.object({
  id: z.string(),
  kind: z.string(),
  mime: z.string(),
  name: z.string(),
  size: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
}) satisfies z.ZodType<NotebookFileView>;
