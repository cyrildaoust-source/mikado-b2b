import type { LoaderFunctionArgs } from "react-router";
import { resolveShare, shareTerms } from "../services/share.server";

/** Conditions de vente du bureau, servies par le même lien secret. */
export async function loader({ params }: LoaderFunctionArgs) {
  const share = await resolveShare(String(params.token), false);
  const pdf =
    share.status === "open" ? await shareTerms(share.quoteId, share.revisionId) : null;
  if (!pdf)
    return new Response("Conditions indisponibles", {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="conditions-de-vente.pdf"',
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
