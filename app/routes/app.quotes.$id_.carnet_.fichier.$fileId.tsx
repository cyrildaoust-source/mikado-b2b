import type { LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess } from "../services/quotes.server";
import { getFile } from "../services/notebook.server";
import { contentDisposition, opensInline } from "../domain/notebook";

/**
 * Photo ou document du carnet, visible des seules personnes qui voient le
 * devis. Photo et PDF s'ouvrent dans l'onglet ; le reste se télécharge.
 * « ?telecharger » force le téléchargement.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const f = await getFile(id, String(params.fileId));
  if (!f) throw new Response("Fichier introuvable", { status: 404 });
  const inline = opensInline(f.mime) && !new URL(request.url).searchParams.has("telecharger");
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": inline ? f.mime : "application/octet-stream",
      "Content-Disposition": contentDisposition(f.name, inline),
      "Content-Length": String(f.data.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      // Une photo ouverte dans l'onglet n'exécute rien au nom de l'outil. Le PDF
      // garde la visionneuse du navigateur, qu'un « sandbox » désactive.
      ...(f.mime === "application/pdf"
        ? {}
        : { "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" }),
    },
  });
}
