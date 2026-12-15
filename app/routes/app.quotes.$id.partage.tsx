import type { LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess } from "../services/quotes.server";
import { shareMailPreview } from "../services/share-mail.server";
import { publicMessage } from "../services/errors.server";

/**
 * Aperçu de l'e-mail de « Partager » (constat 2, 15/12/2026) : objet et corps
 * rendus par le même gabarit que l'envoi réel, avec le mot de l'architecte.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const u = new URL(request.url);
  try {
    const preview = await shareMailPreview(
      c.shop,
      id,
      Number(u.searchParams.get("version")),
      u.searchParams.get("message") ?? "",
      u.origin,
    );
    return Response.json(preview, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return Response.json({ error: publicMessage(e, "devis") }, { status: 400 });
  }
}
