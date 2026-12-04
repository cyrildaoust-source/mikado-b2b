import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { getBrandLogo } from "../services/brand-logo.server";

/** Logo d'une marque : /app/marques/logo?marque=<marque>&v=<version>. */
export async function loader({ request }: LoaderFunctionArgs) {
  await context(request);
  const vendor = new URL(request.url).searchParams.get("marque") || "";
  const logo = vendor ? await getBrandLogo(vendor) : null;
  if (!logo) throw new Response("Aucun logo", { status: 404 });
  return new Response(new Uint8Array(logo.data), {
    headers: {
      "Content-Type": logo.mime,
      // L'adresse change avec le logo (v=) : le navigateur le garde.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      // Un SVG ouvert seul dans un onglet n'exécute rien.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
