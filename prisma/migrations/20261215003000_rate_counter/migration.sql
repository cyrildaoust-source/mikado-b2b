-- Compteur générique de throttle.server.ts, sorti de la table des échecs de connexion.
CREATE TABLE "RateCounter" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RateCounter_pkey" PRIMARY KEY ("key")
);

-- Les compteurs déjà posés dans "AuthThrottle" déménagent, limites en cours comprises.
WITH moved AS (
  DELETE FROM "AuthThrottle"
  WHERE "key" LIKE 'relink:%' OR "key" LIKE 'places:%'
  RETURNING "key", "failures", "windowStart"
)
INSERT INTO "RateCounter" ("key", "count", "windowStart")
SELECT "key", "failures", "windowStart" FROM moved;
