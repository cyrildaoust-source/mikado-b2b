import { demoProducts, demoThumbnail } from "../services/catalog.server";
import { isDemo } from "../services/context.server";

// Seules les illustrations du catalogue fictif peuvent être servies ici.
const illustrations = new Map(demoProducts.map(({ image }) => [demoThumbnail(image), image]));

export function loader({ request }: { request: Request }) {
  const image = isDemo() && illustrations.get(new URL(request.url).pathname);
  if (!image) throw new Response(null, { status: 404 });
  return new Response(decodeURIComponent(image.slice(image.indexOf(",") + 1)), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
