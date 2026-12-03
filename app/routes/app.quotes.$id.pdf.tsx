import type { ActionFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess } from "../services/quotes.server";
import { quotePdf } from "../services/pdf.server";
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
  const pdf = await quotePdf(c.shop, id, version);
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
