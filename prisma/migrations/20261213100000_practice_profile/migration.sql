-- Profession à l'inscription et questionnaire de pratique (Cyril, 13/12/2026).
ALTER TABLE "ReferralRequest" ADD COLUMN "profession" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ReferralRequest" ADD COLUMN "professionOther" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ReferralRequest" ADD COLUMN "web" TEXT NOT NULL DEFAULT '';

CREATE TABLE "PracticeProfile" (
    "userId" INTEGER NOT NULL,
    "profession" TEXT NOT NULL DEFAULT '',
    "professionOther" TEXT NOT NULL DEFAULT '',
    "teamSize" TEXT NOT NULL DEFAULT '',
    "projectTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "projectsPerYear" TEXT NOT NULL DEFAULT '',
    "budget" TEXT NOT NULL DEFAULT '',
    "regions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "styles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "interests" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" TEXT NOT NULL DEFAULT '',
    "sourceOther" TEXT NOT NULL DEFAULT '',
    "brands" TEXT NOT NULL DEFAULT '',
    "instagram" TEXT NOT NULL DEFAULT '',
    "comment" TEXT NOT NULL DEFAULT '',
    "completedAt" TIMESTAMP(3),
    "skippedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticeProfile_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "PracticeProfile" ADD CONSTRAINT "PracticeProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
