import { ImageIcon } from "lucide-react";
import { safeImage } from "../QuoteDocument";
import { sized } from "../catalog/image";

/**
 * Vignette d'une ligne du devis : la photo, ou une icône d'image du même
 * trait que les icônes du menu (relecture du 14/12/2026, défaut 79 : un
 * losange « ◇ » servait d'image de remplacement).
 */
export function ProductThumb({ image }: { image?: string | null }) {
  const src = safeImage(image ?? "");
  return src ? (
    <img className="product-thumb" src={sized(src, 160)} alt="" />
  ) : (
    <span className="product-placeholder" aria-hidden="true">
      <ImageIcon className="size-4" strokeWidth={1.5} />
    </span>
  );
}
