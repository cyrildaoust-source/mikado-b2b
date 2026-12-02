-- Cabinet partagé (Cyril, 02/12/2026) : un cabinet regroupe un ou plusieurs
-- architectes ; la fiche, la classe et le chiffre sur 15 mois sont ceux du
-- cabinet. Chaque architecte existant reçoit son cabinet, dont il est titulaire,
-- repris de son ancienne fiche ; ses devis y sont rattachés.

CREATE TABLE "Firm" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'company',
    "name" TEXT NOT NULL DEFAULT '',
    "street" TEXT NOT NULL DEFAULT '',
    "box" TEXT NOT NULL DEFAULT '',
    "postalCode" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "country" TEXT NOT NULL DEFAULT 'BE',
    "placeId" TEXT NOT NULL DEFAULT '',
    "legacyAddress" TEXT NOT NULL DEFAULT '',
    "vat" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "website" TEXT NOT NULL DEFAULT '',
    "logoMime" TEXT,
    "logo" BYTEA,
    "classId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "seedUserId" INTEGER,

    CONSTRAINT "Firm_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FirmMemberRequest" (
    "id" SERIAL NOT NULL,
    "firmId" INTEGER NOT NULL,
    "requestedById" INTEGER,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "userId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handledAt" TIMESTAMP(3),

    CONSTRAINT "FirmMemberRequest_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Quote" ADD COLUMN "firmId" INTEGER;
ALTER TABLE "User" ADD COLUMN "firmId" INTEGER,
ADD COLUMN "firmOwner" BOOLEAN NOT NULL DEFAULT false;

-- Un cabinet par architecte (compte boutique compris), avec sa classe, la date
-- d'ouverture de son compte (bonus de bienvenue) et son ancienne fiche.
-- L'ancienne adresse libre reste dans "legacyAddress" : l'outil la découpe en
-- rue, code postal et commune à la prochaine ouverture de la fiche.
INSERT INTO "Firm" ("name", "legacyAddress", "vat", "phone", "email", "website",
  "logoMime", "logo", "classId", "createdAt", "updatedAt", "seedUserId")
SELECT COALESCE(f."name", ''), COALESCE(f."address", ''), COALESCE(f."vat", ''),
  COALESCE(f."phone", ''), COALESCE(f."email", ''), COALESCE(f."website", ''),
  f."logoMime", f."logo", u."classId", u."createdAt",
  COALESCE(f."updatedAt", CURRENT_TIMESTAMP), u."id"
FROM "User" u
LEFT JOIN "FirmProfile" f ON f."userId" = u."id"
WHERE u."role" = 'architect'
ORDER BY u."id";

UPDATE "User" u SET "firmId" = f."id", "firmOwner" = true
FROM "Firm" f WHERE f."seedUserId" = u."id";

UPDATE "Quote" q SET "firmId" = u."firmId"
FROM "User" u WHERE q."ownerId" = u."id" AND u."firmId" IS NOT NULL;

ALTER TABLE "Firm" DROP COLUMN "seedUserId";

ALTER TABLE "FirmProfile" DROP CONSTRAINT "FirmProfile_userId_fkey";
DROP TABLE "FirmProfile";
ALTER TABLE "User" DROP CONSTRAINT "User_classId_fkey";
ALTER TABLE "User" DROP COLUMN "classId";

CREATE INDEX "FirmMemberRequest_status_idx" ON "FirmMemberRequest"("status");
CREATE INDEX "FirmMemberRequest_firmId_idx" ON "FirmMemberRequest"("firmId");
CREATE INDEX "Quote_firmId_idx" ON "Quote"("firmId");

ALTER TABLE "Quote" ADD CONSTRAINT "Quote_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Firm" ADD CONSTRAINT "Firm_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ArchitectClass"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FirmMemberRequest" ADD CONSTRAINT "FirmMemberRequest_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FirmMemberRequest" ADD CONSTRAINT "FirmMemberRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
