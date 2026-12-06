-- Droit d'engager le bureau (audit, constat 03). Additive ; vrai par défaut :
-- les collègues existants gardent ce qu'ils pouvaient faire.
ALTER TABLE "User" ADD COLUMN "canCommit" BOOLEAN NOT NULL DEFAULT true;
