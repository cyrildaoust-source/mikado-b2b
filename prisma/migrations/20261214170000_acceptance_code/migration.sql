-- Code à 6 chiffres pour signer sur la page (Cyril, 14/12/2026) : empreinte
-- du code envoyé par e-mail et nombre d'essais manqués.
ALTER TABLE "AcceptanceRequest" ADD COLUMN "codeHash" TEXT;
ALTER TABLE "AcceptanceRequest" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;

-- Lien envoyé par e-mail depuis l'application : l'écran dit « envoyé », pas « copié ».
ALTER TABLE "QuoteShare" ADD COLUMN "mailedAt" TIMESTAMP(3);

-- Commande contresignée annulée par Mikado Deco avant facture (essai, erreur).
ALTER TABLE "QuoteDecision" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "QuoteDecision" ADD COLUMN "cancelledById" INTEGER;
ALTER TABLE "QuoteDecision" ADD COLUMN "cancelReason" TEXT NOT NULL DEFAULT '';
