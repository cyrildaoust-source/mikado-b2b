-- Devis perdu et son motif (Cyril, 14/12/2026) : l'architecte dit pourquoi un
-- devis s'arrête en l'archivant ; la page Activité compte les motifs.
ALTER TABLE "Quote" ADD COLUMN "lostReason" TEXT;
ALTER TABLE "Quote" ADD COLUMN "lostNote" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Quote" ADD COLUMN "lostAt" TIMESTAMP(3);
