import { z } from "zod";
import { fromLibraryRow, type LibraryRow } from "./library";

/** Liste renvoyée par /app/matieres/liste, relue côté navigateur. */
const libraryRowsSchema = z.array(
  z.tuple([z.string(), z.string(), z.string(), z.string(), z.number(), z.number()]),
) satisfies z.ZodType<LibraryRow[]>;

export function readLibraryRows(rows: unknown) {
  return libraryRowsSchema.parse(rows).map(fromLibraryRow);
}
