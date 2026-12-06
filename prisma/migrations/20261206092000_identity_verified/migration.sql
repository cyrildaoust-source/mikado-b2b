-- Rattachement au bureau vérifié (audit, constat 61). Additif. Par défaut, un
-- compte est vérifié (créé par Mikado Deco, collègue invité, comptes existants) ;
-- seule l'ouverture automatique sur un numéro de TVA pose NULL. Les comptes déjà
-- ouverts automatiquement sont repris comme vérifiés pour ne pas bloquer leurs
-- dossiers : leur liste (ReferralRequest.auto = true) est à revoir à la main.
ALTER TABLE "User" ADD COLUMN "identityVerifiedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;
