-- Constat 36 : quantités reçues par ligne, date annoncée, date révisée et cause.
ALTER TABLE "BrandOrder" ADD COLUMN "received" TEXT NOT NULL DEFAULT '{}';
ALTER TABLE "BrandOrder" ADD COLUMN "expectedAt" TIMESTAMP(3);
ALTER TABLE "BrandOrder" ADD COLUMN "revisedAt" TIMESTAMP(3);
ALTER TABLE "BrandOrder" ADD COLUMN "delayCause" TEXT NOT NULL DEFAULT '';
-- Constat 76 : tâches ouvertes et livraisons récentes sans balayer tous les devis.
CREATE INDEX "Quote_shop_deliveredAt_idx" ON "Quote"("shop", "deliveredAt");
