import type { LoaderFunctionArgs } from "react-router";
import { context, isExternal, type Context } from "../services/context.server";
import { libraryShelf, listLibrary } from "../services/library.server";
import { toLibraryRow } from "../domain/library";

function asksFullLibrary(request: Request, c: Context) {
  return new URL(request.url).searchParams.has("frais") && !isExternal(c);
}

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (asksFullLibrary(request, c))
    return Response.json((await listLibrary()).map(toLibraryRow), {
      headers: { "Cache-Control": "private, no-store" },
    });
  const { all } = await libraryShelf();
  return Response.json(all.map(toLibraryRow), {
    headers: { "Cache-Control": "private, max-age=300" },
  });
}
