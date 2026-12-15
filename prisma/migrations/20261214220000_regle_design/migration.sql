-- Règles du design changées depuis /mark.
CREATE TABLE "RegleDesign" (
    "cle" TEXT NOT NULL,
    "valeur" TEXT NOT NULL,
    "par" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegleDesign_pkey" PRIMARY KEY ("cle")
);
