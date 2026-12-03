-- Ouverture automatique des accès parrainés (Cyril, 03/12/2026) : numéro de
-- TVA contrôlé, accès ouvert sans intervention, note du contrôle. Une
-- inscription directe n'a pas de parrain.
ALTER TABLE "ReferralRequest" ADD COLUMN "vat" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ReferralRequest" ADD COLUMN "auto" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ReferralRequest" ADD COLUMN "note" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ReferralRequest" ALTER COLUMN "referrerId" DROP NOT NULL;
