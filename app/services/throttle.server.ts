import db from "../db.server";

export async function underLimit(key: string, limit: number, minutes: number) {
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateCounter" ("key", "count", "windowStart") VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateCounter"."windowStart" < now() - make_interval(mins => ${minutes}::int) THEN 1 ELSE "RateCounter"."count" + 1 END,
      "windowStart" = CASE WHEN "RateCounter"."windowStart" < now() - make_interval(mins => ${minutes}::int) THEN now() ELSE "RateCounter"."windowStart" END
    RETURNING "count"`;
  return (rows[0]?.count ?? 0) <= limit;
}
