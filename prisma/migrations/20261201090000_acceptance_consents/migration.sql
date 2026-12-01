-- Cases cochées par le client avant d'accepter le devis.
ALTER TABLE "QuoteDecision" ADD COLUMN "termsAccepted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "QuoteDecision" ADD COLUMN "firmOrder" BOOLEAN NOT NULL DEFAULT false;
