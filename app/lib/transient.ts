/**
 * Panne passagère de la base (connexion lente, pool saturé, redémarrage) :
 * l'action le dit simplement et la saisie se réenregistre, au lieu d'afficher
 * la page d'erreur qui faisait perdre la saisie en cours (07/12/2026).
 */
const CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024"]);

export function isTransientDbError(e: unknown) {
  if (!e || typeof e !== "object") return false;
  // SAFETY: erreur Prisma ou réseau : seuls ces champs, optionnels, sont lus.
  const err = e as { name?: string; code?: string; errorCode?: string; message?: string };
  return (
    err.name === "PrismaClientInitializationError" ||
    CODES.has(err.code ?? "") ||
    CODES.has(err.errorCode ?? "") ||
    /Timed out fetching a new connection|Can't reach database server|Connection terminated/i.test(
      err.message ?? "",
    )
  );
}

export const TRANSIENT_MESSAGE =
  "Le serveur a mis trop de temps à répondre. Votre saisie est gardée sur cet appareil et se réenregistre dans un instant.";
