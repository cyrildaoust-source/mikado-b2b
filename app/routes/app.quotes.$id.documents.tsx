import type { LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess } from "../services/quotes.server";
import { documentSource, presentationPdf } from "../services/documents.server";
import { PdfPending, quotePdf } from "../services/pdf.server";
import { acceptanceForRevision } from "../services/share.server";
import { audit } from "../services/audit-log.server";
import { withAcceptance } from "../domain/acceptance-pdf";
import {
  documentFileName,
  isDocumentKind,
  isFrozenLayout,
  readOptions,
} from "../domain/documents";
import db from "../db.server";
import { requestLang } from "../i18n/lang.server";

/**
 * Présentations PDF d'une version du devis (Cyril, 10/12/2026) :
 * `?modele=inspiration|commercial|fournisseur&version=<v>` et les réglages du
 * modèle. `apercu=1` ouvre le PDF dans l'onglet au lieu de le télécharger.
 * Le devis commercial aux réglages d'origine est le PDF figé de la révision.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  const url = new URL(request.url);
  const kind = url.searchParams.get("modele");
  const version = Number(url.searchParams.get("version"));
  if (!isDocumentKind(kind)) throw new Response("Modèle inconnu", { status: 400 });
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(version) || version < 1)
    throw new Response("Version invalide", { status: 400 });
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const options = readOptions(kind, url.searchParams);
  const src = await documentSource(c.shop, id, version);
  if (kind === "commercial" && !src.published)
    throw new Response("Figez une version du devis (« Projet › Documents ») avant de télécharger le devis commercial.", { status: 409 });
  let bytes: Uint8Array;
  if (isFrozenLayout(kind, options)) {
    try {
      bytes = (await quotePdf(c.shop, id, version)).bytes;
    } catch (e) {
      if (e instanceof PdfPending)
        throw new Response("Le PDF de cette version est en préparation. Réessayez dans un instant.", {
          status: 503,
          headers: { "Retry-After": "3" },
        });
      throw e;
    }
  } else bytes = await presentationPdf(src, kind, options, await requestLang(request));
  // Le devis commercial d'une révision acceptée garde sa page d'acceptation.
  let suffix = "";
  if (kind === "commercial") {
    const revision = await db.revision.findUnique({
      where: { quoteId_version: { quoteId: id, version } },
      select: { id: true, publishedNumber: true },
    });
    const accepted = revision && (await acceptanceForRevision(id, revision.id));
    if (accepted) {
      bytes = await withAcceptance(bytes, {
        ...accepted,
        number: src.number,
        version: revision.publishedNumber || version,
      });
      suffix = accepted.direct ? " commande" : " signe";
    }
  }
  await audit({
    kind: "project.document",
    shop: c.shop,
    actor: c.actor,
    ref: id,
    detail: { modele: kind, version, reglages: url.search.slice(1) },
  });
  const name = `${documentFileName(src.number, kind, src.fileVersion)}${suffix}.pdf`;
  const ascii = name.normalize("NFD").replace(/[^\x20-\x7e]/g, "");
  const inline = url.searchParams.get("apercu") === "1";
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
