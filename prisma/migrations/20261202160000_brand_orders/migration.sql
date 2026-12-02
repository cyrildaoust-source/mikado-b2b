-- Suivi des commandes par marque et retours du client sans acceptation
-- (Cyril, 02/12/2026).
ALTER TABLE "Quote" ADD COLUMN "deliveredAt" TIMESTAMP(3);

CREATE TABLE "BrandOrder" (
    "id" SERIAL NOT NULL,
    "quoteId" INTEGER NOT NULL,
    "vendor" TEXT NOT NULL,
    "orderedAt" TIMESTAMP(3),
    "reference" TEXT NOT NULL DEFAULT '',
    "arrivedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BrandOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BrandOrder_quoteId_vendor_key" ON "BrandOrder"("quoteId", "vendor");
ALTER TABLE "BrandOrder" ADD CONSTRAINT "BrandOrder_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "QuoteFeedback" (
    "id" SERIAL NOT NULL,
    "quoteId" INTEGER NOT NULL,
    "shareId" INTEGER NOT NULL,
    "revisionId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "choices" TEXT NOT NULL,
    "gross" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuoteFeedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "QuoteFeedback_quoteId_createdAt_idx" ON "QuoteFeedback"("quoteId", "createdAt");
CREATE INDEX "QuoteFeedback_shareId_idx" ON "QuoteFeedback"("shareId");
ALTER TABLE "QuoteFeedback" ADD CONSTRAINT "QuoteFeedback_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
