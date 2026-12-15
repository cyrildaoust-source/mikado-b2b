import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { libraryShelf, listLibrary } from "../services/library.server";
import { toLibraryRow } from "../domain/library";

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (new URL(request.url).searchParams.has("frais") && (!c.user || c.user.role === "admin"))
    return Response.json((await listLibrary()).map(toLibraryRow), {
      headers: { "Cache-Control": "private, no-store" },
    });
  const { all } = await libraryShelf();
  return Response.json(all.map(toLibraryRow), {
    headers: { "Cache-Control": "private, max-age=300" },
  });
}
