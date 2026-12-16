type Photo = { url: string; alt: string };
type Product = { title: string; image: string; imageAlt: string; images: Photo[] };

function imageKey(url: string) {
  return url.split("?")[0];
}

/** La couverture Shopify peut représenter une autre finition que la première de la liste. */
export function coverVariant<V extends { image: string }>(cover: string, variants: V[]) {
  const key = imageKey(cover);
  return key ? variants.find((variant) => imageKey(variant.image) === key) : undefined;
}

export function productGallery(product: Product, variant?: { image: string; title: string }) {
  const photos: Photo[] = [];
  const seen = new Set<string>();
  const add = (url: string, alt: string) => {
    const key = imageKey(url);
    if (!key || seen.has(key)) return;
    seen.add(key);
    photos.push({ url, alt: alt || product.title });
  };
  if (variant?.image) {
    const alt = variant.title === "Default Title" ? product.title : `${product.title} — ${variant.title}`;
    add(variant.image, alt);
  }
  add(product.image, product.imageAlt);
  for (const photo of product.images) add(photo.url, photo.alt);
  return photos;
}
