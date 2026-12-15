import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { getBrandLogo } from "../services/brand-logo.server";

export async function loader({ request }: LoaderFunctionArgs) {
  await context(request);
  const vendor = new URL(request.url).searchParams.get("marque") || "";
  const logo = vendor ? await getBrandLogo(vendor) : null;
  if (!logo) throw new Response("Aucun logo", { status: 404 });
  return new Response(new Uint8Array(logo.data), {
    headers: {
      "Content-Type": logo.mime,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
