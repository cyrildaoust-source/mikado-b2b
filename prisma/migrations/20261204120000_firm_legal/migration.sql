-- Mentions légales du bureau (Cyril, 02/12 et 04/12/2026) : forme juridique
-- (« PP » pour un indépendant), tribunal du RPM, IBAN, BIC, numéro de l'Ordre.
ALTER TABLE "FirmProfile"
  ADD COLUMN "legalForm" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "rpm" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "iban" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "bic" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "orderNumber" TEXT NOT NULL DEFAULT '';
