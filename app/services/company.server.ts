/**
 * Identité de l'éditeur de l'outil pro (audit, constat 02). Dénomination et
 * numéro d'entreprise repris des CGV de la boutique ; chaque valeur se
 * remplace par la variable d'environnement correspondante. À vérifier par
 * Mikado Deco avant la mise en ligne.
 */
export function companyIdentity() {
  return {
    tradeName: "Mikado Deco",
    legalName: process.env.COMPANY_LEGAL_NAME || "MIKADO M-O-A SRL",
    companyNumber: process.env.COMPANY_NUMBER || "0839.015.455",
    vat: process.env.SELLER_VAT || "",
    address: process.env.COMPANY_ADDRESS || "Rue du Doyenné 75, 1180 Uccle, Belgique",
    email: process.env.SELLER_EMAIL || "shop@mikadodeco.be",
    phone: process.env.SELLER_PHONE || "",
    host: "Vercel Inc. (États-Unis), serveurs de l'application à Francfort",
  };
}
export type CompanyIdentity = ReturnType<typeof companyIdentity>;
