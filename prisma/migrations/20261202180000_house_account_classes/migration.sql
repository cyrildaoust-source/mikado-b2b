-- Compte boutique de Mikado Deco : devis faits comme un architecte, facturés
-- au client (Cyril, 02/12/2026).
ALTER TABLE "User" ADD COLUMN "house" BOOLEAN NOT NULL DEFAULT false;

-- Nouvelle grille des classes (Cyril, 02/12/2026) : noms de matières, chiffre
-- sur 15 mois, 20 % au plus haut. Posée seulement si la grille de départ du
-- 26/11/2026 est restée telle quelle ; une grille modifiée dans « Accès » n'est
-- pas touchée. Les identifiants sont gardés : les architectes gardent leur classe.
DO $$
BEGIN
  IF (SELECT count(*) FROM "ArchitectClass") = 4
     AND EXISTS (SELECT 1 FROM "ArchitectClass" WHERE "name" = 'Esquisse' AND "discount" = 10 AND "threshold" = 0)
     AND EXISTS (SELECT 1 FROM "ArchitectClass" WHERE "name" = 'Plan' AND "discount" = 12 AND "threshold" = 1500000)
     AND EXISTS (SELECT 1 FROM "ArchitectClass" WHERE "name" = 'Projet' AND "discount" = 14 AND "threshold" = 3500000)
     AND EXISTS (SELECT 1 FROM "ArchitectClass" WHERE "name" = 'Signature' AND "discount" = 16 AND "threshold" = 7500000)
  THEN
    UPDATE "ArchitectClass" SET "name" = 'Lin', "discount" = 10, "threshold" = 0 WHERE "name" = 'Esquisse';
    UPDATE "ArchitectClass" SET "name" = 'Chêne', "discount" = 12, "threshold" = 2000000 WHERE "name" = 'Plan';
    UPDATE "ArchitectClass" SET "name" = 'Travertin', "discount" = 14, "threshold" = 4500000 WHERE "name" = 'Projet';
    UPDATE "ArchitectClass" SET "name" = 'Laiton', "discount" = 17, "threshold" = 9000000 WHERE "name" = 'Signature';
    INSERT INTO "ArchitectClass" ("name", "discount", "threshold") VALUES ('Marbre', 20, 15000000);
  ELSIF NOT EXISTS (SELECT 1 FROM "ArchitectClass") THEN
    INSERT INTO "ArchitectClass" ("name", "discount", "threshold") VALUES
      ('Lin', 10, 0), ('Chêne', 12, 2000000), ('Travertin', 14, 4500000),
      ('Laiton', 17, 9000000), ('Marbre', 20, 15000000);
  END IF;
END $$;
