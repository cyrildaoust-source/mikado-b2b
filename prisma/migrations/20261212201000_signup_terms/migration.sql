ALTER TABLE "ReferralRequest" ADD COLUMN "termsVersion" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ReferralRequest" ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
