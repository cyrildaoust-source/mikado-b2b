/**
 * Nom de l'outil, à un seul endroit (Cyril, 03/12/2026) : « Mikado Pro ».
 * Le nom pourrait changer bientôt ; il suffira de le changer ici.
 * La société, elle, reste Mikado Deco (factures, coordonnées, conditions).
 */
export const APP_NAME = "Mikado Pro";

/** Logotype : le nom écrit en capitales dans le texte, jamais par le CSS (pas de text-transform). */
export const WORDMARK = APP_NAME.toLocaleUpperCase("fr");

/** Titre d'onglet : « Page · Mikado Pro ». */
export const pageTitle = (page?: string) =>
  page ? `${page} · ${APP_NAME}` : APP_NAME;
