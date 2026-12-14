import db from "../db.server";

export async function underLimit(key: string, limit: number, minutes: number) {
  const rows = await db.$queryRaw<{ failures: number }[]>`
    INSERT INTO "AuthThrottle" ("key", "failures", "windowStart") VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET
      "failures" = CASE WHEN "AuthThrottle"."windowStart" < now() - make_interval(mins => ${minutes}::int) THEN 1 ELSE "AuthThrottle"."failures" + 1 END,
      "windowStart" = CASE WHEN "AuthThrottle"."windowStart" < now() - make_interval(mins => ${minutes}::int) THEN now() ELSE "AuthThrottle"."windowStart" END
    RETURNING "failures"`;
  return (rows[0]?.failures ?? 0) <= limit;
}
