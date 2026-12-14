-- Conditions générales de vente du bureau en PDF (Cyril, 14/12/2026) : sur la
-- fiche du bureau, et figées avec l'accord du client.
ALTER TABLE "FirmProfile" ADD COLUMN "salesTermsPdf" BYTEA;
ALTER TABLE "FirmProfile" ADD COLUMN "salesTermsPdfName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "QuoteDecision" ADD COLUMN "termsPdf" BYTEA;
