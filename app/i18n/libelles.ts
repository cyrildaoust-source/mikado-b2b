/**
 * Constat 25 : un geste, un nom. Les libellés des gestes répétés d'un écran à
 * l'autre, à passer à t() : `t(LIBELLES.alternative)`. tests/libelles.test.ts
 * vérifie leur traduction.
 */
export const LIBELLES = {
  nouveauDevis: "Nouveau devis",
  alternative: "Proposer une alternative",
  option: "Ajouter une option",
  lot: "Faire un lot",
  deplacer: "Déplacer",
  voirFiche: "Voir la fiche",
  supprimer: "Supprimer",
  remise: "Remise %",
  quantite: "Quantité",
  prix: "Prix HTVA",
  total: "Total HTVA",
  fermer: "Fermer",
  annuler: "Annuler",
} as const;
