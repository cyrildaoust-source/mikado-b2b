-- Constat 23 : accord ferme confirmé par un lien envoyé au client. Additive.
CREATE TABLE "AcceptanceRequest" (
    "id" SERIAL NOT NULL,
    "shareId" INTEGER NOT NULL,
    "quoteId" INTEGER NOT NULL,
    "revisionId" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "ip" TEXT NOT NULL DEFAULT '',
    "agent" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    CONSTRAINT "AcceptanceRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AcceptanceRequest_tokenHash_key" ON "AcceptanceRequest"("tokenHash");
CREATE INDEX "AcceptanceRequest_shareId_createdAt_idx" ON "AcceptanceRequest"("shareId", "createdAt");
ALTER TABLE "AcceptanceRequest" ADD CONSTRAINT "AcceptanceRequest_shareId_fkey" FOREIGN KEY ("shareId") REFERENCES "QuoteShare"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "QuoteDecision" ADD COLUMN "confirmedEmail" TEXT;
ALTER TABLE "QuoteDecision" ADD COLUMN "requestedAt" TIMESTAMP(3);
