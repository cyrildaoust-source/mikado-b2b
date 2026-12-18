type Photo = { url: string; alt: string };
type Product = {
  title: string;
  image: string;
  imageAlt: string;
  images: Photo[];
  dimensionDrawings?: Photo[];
  productVariants?: { image: string }[];
  options?: { values: string[] }[];
};
export type ProductMedia = {
  alt?: string | null;
  image?: { url: string; altText?: string | null } | null;
};
const GALLERY_LIMIT = 20;

function imageKey(url: string) {
  return url.split("?")[0];
}

/** L'importateur réserve le préfixe du dessin à toutes les marques.
 * La boutique accepte aussi les anciens libellés validés pour &Tradition. */
export function splitProductMedia(
  product: { vendor: string; title: string },
  media: ProductMedia[],
  finishes: { image: string }[] = [],
) {
  const legacy = ["tradition", "andtradition"].includes(product.vendor.toLowerCase().replace(/[^a-z]/g, ""));
  const isDrawing = (alt?: string | null) =>
    alt?.startsWith("Dessin de dimensions — ") ||
    (legacy && /\b(?:dessin technique|sch[eé]ma (?:de )?dimensions|dimension(?:al)? drawing)\b/i.test(alt ?? ""));
  const drawings = new Map<string, Photo>();
  const photos = new Map<string, Photo>();
  for (const { alt, image } of media) {
    if (!image?.url) continue;
    const key = imageKey(image.url);
    const label = isDrawing(alt) ? alt : isDrawing(image.altText) ? image.altText : null;
    if (label) {
      // Une copie sans légende peut précéder le dessin dans les médias Shopify.
      photos.delete(key);
      if (!drawings.has(key)) drawings.set(key, { url: image.url, alt: label });
    } else if (!drawings.has(key) && !photos.has(key)) {
      photos.set(key, { url: image.url, alt: image.altText || alt || product.title });
    }
  }
  // Ne pas perdre les vues en situation qui suivent les photos de finition.
  const linked = new Set(finishes.map((v) => imageKey(v.image)));
  const images = [...photos.values()];
  if (linked.size) images.sort((a, b) => Number(linked.has(imageKey(a.url))) - Number(linked.has(imageKey(b.url))));
  return {
    images: images.slice(0, GALLERY_LIMIT),
    dimensionDrawings: [...drawings.values()],
  };
}

/** La couverture Shopify peut représenter une autre finition que la première de la liste. */
export function coverVariant<V extends { image: string }>(cover: string, variants: V[]) {
  const key = imageKey(cover);
  return key ? variants.find((variant) => imageKey(variant.image) === key) : undefined;
}

export function productGallery(product: Product, variant?: { image: string; title: string }) {
  const photos: Photo[] = [];
  const seen = new Set(product.dimensionDrawings?.map(({ url }) => imageKey(url)));
  const add = (url: string, alt: string) => {
    const key = imageKey(url);
    if (!key || seen.has(key) || photos.length >= GALLERY_LIMIT) return;
    seen.add(key);
    photos.push({ url, alt: alt || product.title });
  };
  if (variant?.image) {
    const alt = variant.title === "Default Title" ? product.title : `${product.title} — ${variant.title}`;
    add(variant.image, alt);
    // Quand le sélecteur montre les combinaisons, les miniatures de la
    // galerie ne doivent pas montrer une autre finition au même prix affiché.
    if (product.options && product.options.filter((o) => o.values.length > 1).length > 1) {
      for (const v of product.productVariants ?? []) seen.add(imageKey(v.image));
    }
  }
  add(product.image, product.imageAlt);
  for (const photo of product.images) add(photo.url, photo.alt);
  return photos;
}
