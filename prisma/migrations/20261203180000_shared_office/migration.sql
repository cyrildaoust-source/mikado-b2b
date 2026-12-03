-- Bureau partagé (Cyril, 03/12/2026) : un collègue invité rejoint le bureau
-- de la personne qui l'a créé, au même numéro d'entreprise.
ALTER TABLE "User" ADD COLUMN "officeId" INTEGER;
ALTER TABLE "User" ADD CONSTRAINT "User_officeId_fkey" FOREIGN KEY ("officeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "User_officeId_idx" ON "User"("officeId");

-- Numéro d'entreprise sans TVA active (Cyril, 03/12/2026) : la demande attend
-- l'accord de Cyril au lieu d'être refusée, et le PDF écrit « N° d'entreprise ».
ALTER TABLE "ReferralRequest" ADD COLUMN "vatActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "FirmProfile" ADD COLUMN "vatActive" BOOLEAN NOT NULL DEFAULT true;
