type Photo = { url: string; alt: string };
type Product = { title: string; image: string; imageAlt: string; images: Photo[] };

/** La carte, la fiche et le devis commencent par le même visuel du produit.
 * Une finition peut compléter la galerie, même si Shopify la renvoie déjà redimensionnée. */
export function productGallery(product: Product, variant?: { image: string; title: string }) {
  const photos: Photo[] = [];
  const seen = new Set<string>();
  const add = (url: string, alt: string) => {
    const key = url.split("?")[0];
    if (!key || seen.has(key)) return;
    seen.add(key);
    photos.push({ url, alt: alt || product.title });
  };
  add(product.image, product.imageAlt);
  const finish = variant?.image.split("?")[0];
  for (const photo of product.images) {
    if (photo.url.split("?")[0] !== finish) add(photo.url, photo.alt);
  }
  if (variant) add(variant.image, variant.title === "Default Title" ? product.title : variant.title);
  return photos;
}
