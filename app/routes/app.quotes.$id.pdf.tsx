import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess } from "../services/quotes.server";
import { PdfPending, quotePdf } from "../services/pdf.server";
import { pdfStatus } from "../services/pdf-lease.server";
import { withAcceptance } from "../domain/acceptance-pdf";
import { acceptanceForRevision } from "../services/share.server";
import db from "../db.server";
export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  const body = await request.formData();
  const id = Number(params.id),
    version = Number(body.get("version"));
  if (
    !Number.isSafeInteger(id) ||
    !Number.isSafeInteger(version) ||
    version < 1
  )
    throw new Response("Version invalide", { status: 400 });
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  let pdf: Awaited<ReturnType<typeof quotePdf>>;
  try {
    pdf = await quotePdf(c.shop, id, version);
  } catch (e) {
    // Constat 80 : rendu en cours ailleurs ou file pleine : le navigateur attend et redemande.
    if (e instanceof PdfPending)
      return Response.json(
        { pending: true, ...e.status, message: e.key, vars: e.vars },
        { status: e.status.state === "failed" ? 500 : 202, headers: { "Retry-After": "3", "Cache-Control": "no-store" } },
      );
    throw e;
  }
  // Une révision acceptée par le client se télécharge avec la page d'acceptation.
  const revision = await db.revision.findUnique({
    where: { quoteId_version: { quoteId: id, version } },
    select: { id: true, publishedNumber: true },
  });
  const accepted = revision && (await acceptanceForRevision(id, revision.id));
  const bytes = accepted
    ? await withAcceptance(pdf.bytes, {
        ...accepted,
        number: pdf.number,
        version: revision.publishedNumber || version,
      })
    : pdf.bytes;
  const name = `${pdf.number}-${pdf.fileVersion}${accepted ? (accepted.direct ? "-commande" : "-signe") : ""}.pdf`;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Constat 80 : état du PDF d'une version (prêt, en préparation, en échec). */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id),
    version = Number(new URL(request.url).searchParams.get("version"));
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(version) || version < 1)
    throw new Response("Version invalide", { status: 400 });
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const r = await db.revision.findUnique({
    where: { quoteId_version: { quoteId: id, version } },
    select: { id: true },
  });
  if (!r) throw new Response("Version introuvable", { status: 404 });
  return Response.json(await pdfStatus(r.id), { headers: { "Cache-Control": "no-store" } });
}
