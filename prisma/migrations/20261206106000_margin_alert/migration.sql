-- Constat 14 : seuil d'alerte de marge du bureau, en pour cent (vide : seulement marge nulle ou négative).
ALTER TABLE "FirmProfile" ADD COLUMN "marginAlert" INTEGER;
