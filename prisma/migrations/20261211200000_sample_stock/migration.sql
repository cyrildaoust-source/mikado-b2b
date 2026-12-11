-- Échantillons en main au magasin (11/12/2026). Table neuve, rien d'existant ne change.
CREATE TABLE "SampleStock" (
    "id" SERIAL NOT NULL,
    "vendor" TEXT NOT NULL,
    "model" TEXT NOT NULL DEFAULT '',
    "finish" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'autre',
    "group" TEXT NOT NULL DEFAULT '',
    "reference" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampleStock_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SampleStock_vendor_key_key" ON "SampleStock"("vendor", "key");
CREATE INDEX "SampleStock_vendor_idx" ON "SampleStock"("vendor");
