-- Problème à la livraison signalé par l'architecte et marques demandées
-- (Cyril, 14/12/2026, d'après l'étude de marché prescripteurs).
CREATE TABLE "DeliveryIssue" (
    "id" SERIAL NOT NULL,
    "quoteId" INTEGER NOT NULL,
    "userId" INTEGER,
    "kind" TEXT NOT NULL,
    "product" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL,
    "photo" BYTEA,
    "photoMime" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "response" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "DeliveryIssue_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DeliveryIssue_quoteId_idx" ON "DeliveryIssue"("quoteId");
CREATE INDEX "DeliveryIssue_status_idx" ON "DeliveryIssue"("status");
ALTER TABLE "DeliveryIssue" ADD CONSTRAINT "DeliveryIssue_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BrandRequest" (
    "id" SERIAL NOT NULL,
    "shop" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "brand" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BrandRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BrandRequest_shop_createdAt_idx" ON "BrandRequest"("shop", "createdAt");
CREATE INDEX "BrandRequest_userId_idx" ON "BrandRequest"("userId");
