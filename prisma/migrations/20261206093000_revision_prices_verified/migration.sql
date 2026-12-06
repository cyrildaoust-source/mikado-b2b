-- Prix du catalogue relus par le serveur au moment de figer (audit, constat 66).
-- Additif : les révisions déjà figées restent NULL et sont revérifiées avant
-- tout engagement de l'architecte (commande directe, contresignature).
ALTER TABLE "Revision" ADD COLUMN "pricesVerifiedAt" TIMESTAMP(3);
