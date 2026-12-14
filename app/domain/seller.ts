/** Émetteur figé sur une révision : Mikado Deco, ou le cabinet de l'architecte. */
export type Seller = {
  name: string;
  address: string;
  email: string;
  website: string;
  vat: string;
  /**
   * Faux pour un architecte indépendant au numéro d'entreprise sans TVA active
   * (Cyril, 03/12/2026) : le PDF dit « N° d'entreprise » au lieu de « TVA ».
   */
  vatActive?: boolean;
  phone?: string;
  /** Compte qui reçoit les acomptes, figé avec la révision (14/12/2026). */
  iban?: string;
  bic?: string;
  /** Lien vers les conditions de vente du cabinet, figé avec la révision. */
  termsUrl?: string;
  /**
   * Mentions légales du cabinet sous son numéro : RPM, IBAN et BIC, numéro de
   * l'Ordre (app/domain/firm-legal.ts), figées avec la révision.
   */
  legal?: string[];
  /** Logo du cabinet en data URL (PNG, JPEG ou WebP), figé avec la révision. */
  logo?: string;
  kind?: "mikado" | "firm";
  template?: string;
};

export const MIKADO_CONTACT = {
  address: "Rue du Doyenné 75",
  email: "shop@mikadodeco.be",
  website: "www.mikadodeco.be",
};

/**
 * Adresse et coordonnées à imprimer. Les valeurs de Mikado Deco ne servent que
 * pour un ancien devis sans émetteur : un cabinet sans e-mail n'affiche pas
 * celui de Mikado Deco.
 */
export function sellerLines(seller?: Seller | null) {
  if (!seller)
    return {
      address: MIKADO_CONTACT.address,
      contact: [MIKADO_CONTACT.email, MIKADO_CONTACT.website],
    };
  const firm = seller.kind === "firm";
  const pick = (v: string | undefined, fallback: string) =>
    firm ? (v || "").trim() : v || fallback;
  return {
    address: pick(seller.address, MIKADO_CONTACT.address),
    contact: [
      firm ? (seller.phone || "").trim() : "",
      pick(seller.email, MIKADO_CONTACT.email),
      pick(seller.website, MIKADO_CONTACT.website),
    ].filter(Boolean),
  };
}

/** Logo accepté seulement en data URL d'image matricielle (pas de SVG). */
export function safeLogo(src?: string | null) {
  return src && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src)
    ? src
    : undefined;
}

/** Libellé du numéro de l'émetteur : « TVA », ou « N° d'entreprise » sans TVA active. */
export function sellerVatLabel(seller?: Pick<Seller, "vatActive"> | null) {
  return seller?.vatActive === false ? "N° d'entreprise" : "TVA";
}
