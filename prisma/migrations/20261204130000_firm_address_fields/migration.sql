-- Adresse du bureau en champs (Cyril, 04/12/2026). L'adresse imprimée reste
-- dans "address" ; les fiches existantes sont découpées à l'affichage et
-- enregistrées en champs à la prochaine sauvegarde.
ALTER TABLE "FirmProfile"
  ADD COLUMN "street" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "box" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "postalCode" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "city" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "country" TEXT NOT NULL DEFAULT 'BE';
