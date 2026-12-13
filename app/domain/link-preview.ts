/**
 * Aperçu d'un lien partagé (WhatsApp, Messages, e-mail, LinkedIn), Cyril,
 * 13/12/2026 : titre, description et image au lieu d'une adresse nue.
 * Pages publiques d'inscription seulement ; la proposition au client a le sien,
 * sans image ni prix (routes/d.$token.tsx).
 */
import { APP_NAME } from "./brand";

/** Phrase d'accroche de l'inscription, reprise dans l'aperçu du lien. */
export const SIGNUP_LEAD =
  "Choisissez, chiffrez au prix pro, envoyez vos devis. Nous gérons la commande et la livraison.";

/** Image d'aperçu, 1200 × 630, servie depuis public/. */
export const PREVIEW_IMAGE = "/apercu-lien.png";

export function signupPreview(title: string, origin?: string) {
  const tags: Record<string, string>[] = [
    { name: "description", content: SIGNUP_LEAD },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: APP_NAME },
    { property: "og:title", content: title },
    { property: "og:description", content: SIGNUP_LEAD },
    { name: "twitter:card", content: "summary_large_image" },
  ];
  // Une image d'aperçu doit avoir une adresse complète.
  if (origin)
    tags.push(
      { property: "og:image", content: `${origin}${PREVIEW_IMAGE}` },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: APP_NAME },
    );
  return tags;
}
