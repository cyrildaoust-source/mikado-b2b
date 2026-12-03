-- Commande directe de l'architecte (Cyril, 03/12/2026) : il commande lui-même
-- une révision figée, sans faire signer son client. La décision naît
-- contresignée ; prénom et nom sont ceux de l'architecte.
ALTER TABLE "QuoteDecision" ADD COLUMN "direct" BOOLEAN NOT NULL DEFAULT false;
