-- Constat 32 : retour du client repris dans le devis.
ALTER TABLE "QuoteFeedback" ADD COLUMN "appliedAt" TIMESTAMP(3);
