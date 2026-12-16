import { chosen, type QuoteState } from "./quote";
import { documentImage } from "./document-image";

// Ne jamais envoyer l'état d'un devis ni les prix avec les vignettes.
export function projectImages(groups: QuoteState["groups"]) {
  const images = new Set<string>();

  for (const group of groups) {
    const src = documentImage(chosen(group).image);

    if (src) images.add(src);

    if (images.size === 3) break;
  }

  return [...images];
}
