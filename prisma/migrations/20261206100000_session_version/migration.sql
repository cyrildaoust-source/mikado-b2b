-- Version de session par compte (audit, constat 45). Additive : les sessions
-- ouvertes avant le déploiement restent valides (version 0) jusqu'au prochain
-- changement de mot de passe ou « Déconnecter tous les appareils ».
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
