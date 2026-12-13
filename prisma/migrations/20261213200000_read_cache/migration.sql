-- Cache partagé des lectures Shopify lentes (13/12/2026) : la liste à cocher
-- des échantillons d'une marque se relisait sur 1 500 fiches à chaque instance
-- serveur neuve. Gardée ici, toutes les instances la trouvent.
CREATE TABLE "ReadCache" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReadCache_pkey" PRIMARY KEY ("key")
);
