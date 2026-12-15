import { errorFields } from "../domain/fields";

/**
 * Panne passagère de la base (connexion lente, pool saturé, redémarrage) :
 * l'action le dit simplement et la saisie se réenregistre, au lieu d'afficher
 * la page d'erreur qui faisait perdre la saisie en cours (07/12/2026).
 */
const CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024"]);

export function isTransientDbError(cause: unknown) {
  const e = errorFields(cause);
  return (
    e.name === "PrismaClientInitializationError" ||
    CODES.has(e.code) ||
    CODES.has(e.errorCode) ||
    /Timed out fetching a new connection|Can't reach database server|Connection terminated/i.test(
      e.message,
    )
  );
}

export const TRANSIENT_MESSAGE =
  "Le serveur a mis trop de temps à répondre. Votre saisie est gardée sur cet appareil et se réenregistre dans un instant.";
