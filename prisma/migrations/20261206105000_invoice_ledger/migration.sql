-- Constats 38 et 84 : numéro de la facture dans la comptabilité, unique.
ALTER TABLE "QuoteDecision" ADD COLUMN "invoiceNumber" TEXT;
CREATE UNIQUE INDEX "QuoteDecision_invoiceNumber_key" ON "QuoteDecision"("invoiceNumber") WHERE "invoiceNumber" IS NOT NULL;
-- Constat 84 : dernier rapprochement avec l'export comptable, et son résultat.
ALTER TABLE "QuoteDecision" ADD COLUMN "accountingCheckedAt" TIMESTAMP(3);
ALTER TABLE "QuoteDecision" ADD COLUMN "accountingIssue" TEXT NOT NULL DEFAULT '';
