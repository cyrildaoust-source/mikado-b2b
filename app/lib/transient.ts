const CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024"]);

export function isTransientDbError(e: unknown) {
  if (!e || typeof e !== "object") return false;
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
