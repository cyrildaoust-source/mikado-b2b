export type Seller = {
  name: string;
  address: string;
  email: string;
  website: string;
  vat: string;
  vatActive?: boolean;
  phone?: string;
  iban?: string;
  bic?: string;
  termsUrl?: string;
  legal?: string[];
  logo?: string;
  kind?: "mikado" | "firm";
  template?: string;
};

export const MIKADO_CONTACT = {
  address: "Rue du Doyenné 75",
  email: "shop@mikadodeco.be",
  website: "www.mikadodeco.be",
};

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

export function safeLogo(src?: string | null) {
  return src && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src)
    ? src
    : undefined;
}

export function sellerVatLabel(seller?: Pick<Seller, "vatActive"> | null) {
  return seller?.vatActive === false ? "N° d'entreprise" : "TVA";
}
