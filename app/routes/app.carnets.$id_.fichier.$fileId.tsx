import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { getFile, whoOf } from "../services/carnets.server";
import { contentDisposition, opensInline } from "../domain/notebook";

/**
 * Photo ou document d'un carnet, pour qui voit le carnet. Photo et PDF
 * s'ouvrent dans l'onglet ; le reste se télécharge. « ?telecharger » force
 * le téléchargement.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const f = await getFile(whoOf(c), String(params.id), String(params.fileId));
  if (!f) throw new Response("Fichier introuvable", { status: 404 });
  const inline = opensInline(f.mime) && !new URL(request.url).searchParams.has("telecharger");
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": inline ? f.mime : "application/octet-stream",
      "Content-Disposition": contentDisposition(f.name, inline),
      "Content-Length": String(f.data.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ...(f.mime === "application/pdf"
        ? {}
        : { "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" }),
    },
  });
}
