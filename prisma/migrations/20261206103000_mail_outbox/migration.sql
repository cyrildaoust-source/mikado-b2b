-- Constats 90 et 91 : file d'envoi des avis, preuve de remise.
CREATE TABLE "MailOutbox" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "refId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "providerId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "alertedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "bouncedAt" TIMESTAMP(3),
    CONSTRAINT "MailOutbox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MailOutbox_key_key" ON "MailOutbox"("key");
CREATE INDEX "MailOutbox_sentAt_idx" ON "MailOutbox"("sentAt");
CREATE INDEX "MailOutbox_providerId_idx" ON "MailOutbox"("providerId");

ALTER TABLE "DecisionReminder" ADD COLUMN "deliveredAt" TIMESTAMP(3);
ALTER TABLE "DecisionReminder" ADD COLUMN "bouncedAt" TIMESTAMP(3);
CREATE INDEX "DecisionReminder_providerId_idx" ON "DecisionReminder"("providerId");
