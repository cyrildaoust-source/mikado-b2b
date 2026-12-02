-- Mentions légales du cabinet sur ses propositions (Cyril, 02/12/2026) :
-- forme juridique, régime TVA, RPM, compte bancaire, numéro à l'Ordre.
ALTER TABLE "Firm" ADD COLUMN "tradeName" TEXT NOT NULL DEFAULT '',
ADD COLUMN "legalForm" TEXT NOT NULL DEFAULT '',
ADD COLUMN "vatRegime" TEXT NOT NULL DEFAULT 'liable',
ADD COLUMN "rpm" TEXT NOT NULL DEFAULT '',
ADD COLUMN "iban" TEXT NOT NULL DEFAULT '',
ADD COLUMN "bic" TEXT NOT NULL DEFAULT '',
ADD COLUMN "orderNumber" TEXT NOT NULL DEFAULT '';
