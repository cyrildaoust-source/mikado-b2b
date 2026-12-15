/**
 * Message d'une erreur attrapée dans le navigateur (relecture du tour 4,
 * 15/12/2026). Une panne du navigateur (réseau coupé, réponse illisible) a un
 * texte anglais : l'écran montre alors une clé fixe. Seule une `Error` simple,
 * levée par notre code avec la réponse du serveur, garde son texte. Le
 * résultat est une clé française, à passer à t().
 */
export const NETWORK_MESSAGE = "Connexion interrompue. Vérifiez votre réseau, puis réessayez.";

export function shownError(e: unknown, fallback: string) {
  if (e instanceof TypeError) return NETWORK_MESSAGE;
  if (e instanceof Error && e.name === "Error" && e.message) return e.message;
  return fallback;
}
