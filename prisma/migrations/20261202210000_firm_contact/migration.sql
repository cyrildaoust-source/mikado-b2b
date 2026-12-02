-- Personne de contact du cabinet, prénom et nom (Cyril, 02/12/2026). Reprise du
-- nom du titulaire : premier mot en prénom, le reste en nom.
ALTER TABLE "Firm" ADD COLUMN "contactFirstName" TEXT NOT NULL DEFAULT '',
ADD COLUMN "contactLastName" TEXT NOT NULL DEFAULT '';

UPDATE "Firm" f SET
  "contactFirstName" = split_part(btrim(u."name"), ' ', 1),
  "contactLastName" = btrim(substr(btrim(u."name"), length(split_part(btrim(u."name"), ' ', 1)) + 1))
FROM "User" u
WHERE u."firmId" = f."id" AND u."firmOwner" = true;
