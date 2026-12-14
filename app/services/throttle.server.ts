import db from "../db.server";

/**
 * Compteur par fenêtre (table AuthThrottle, réutilisée) : rend vrai tant que
 * la clé reste sous `limit` appels dans la fenêtre de `minutes`. Sert aux
 * services publics payants ou bavards, comme la recherche d'adresse de la page
 * client (test complet du 14/12/2026).
 */
export async function underLimit(key: string, limit: number, minutes: number) {
  const rows = await db.$queryRaw<{ failures: number }[]>`
    INSERT INTO "AuthThrottle" ("key", "failures", "windowStart") VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET
      "failures" = CASE WHEN "AuthThrottle"."windowStart" < now() - make_interval(mins => ${minutes}::int) THEN 1 ELSE "AuthThrottle"."failures" + 1 END,
      "windowStart" = CASE WHEN "AuthThrottle"."windowStart" < now() - make_interval(mins => ${minutes}::int) THEN now() ELSE "AuthThrottle"."windowStart" END
    RETURNING "failures"`;
  return (rows[0]?.failures ?? 0) <= limit;
}
