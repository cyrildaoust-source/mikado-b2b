import { redirect, type LoaderFunctionArgs } from "react-router";

/**
 * Ancien lien de confirmation envoyé par e-mail (constat 23). Depuis le test
 * complet du 14/12/2026, le client signe sur la proposition avec un code à
 * 6 chiffres reçu par e-mail : un ancien lien ramène à la carte de signature.
 */
export async function loader({ params }: LoaderFunctionArgs) {
  return redirect(`/d/${encodeURIComponent(String(params.token))}#accepter`, {
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
