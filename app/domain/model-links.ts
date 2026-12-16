import type { ModelAccess } from "./models3d";

export const pconLink = (vendor: string, productId: string) =>
  `/app/pcon/${encodeURIComponent(vendor)}?p=${encodeURIComponent(productId)}`;

export const ACCESS_NOTE: Record<ModelAccess, string> = {
  public: "Téléchargement libre sur le site de la marque.",
  free_account: "La marque demande un compte gratuit.",
  dealer_login: "Espace réservé aux revendeurs.",
};

export const ACCESS_LABEL: Record<ModelAccess, string> = {
  public: "Accès libre",
  free_account: "Compte gratuit",
  dealer_login: "Réservé aux revendeurs",
};
