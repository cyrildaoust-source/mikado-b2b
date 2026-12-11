-- Demandes d'échantillons suivies (11/12/2026). Tables neuves, rien d'existant ne change.
CREATE TABLE "SampleRequest" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "project" TEXT NOT NULL DEFAULT '',
    "delivery" TEXT NOT NULL DEFAULT 'magasin',
    "neededBy" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'requested',
    "answer" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "readyAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "returnedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "SampleRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SampleRequestItem" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "variantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "finish" TEXT NOT NULL DEFAULT '',
    "sku" TEXT NOT NULL DEFAULT '',
    "image" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "SampleRequestItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SampleRequest_userId_createdAt_idx" ON "SampleRequest"("userId", "createdAt");
CREATE INDEX "SampleRequest_status_createdAt_idx" ON "SampleRequest"("status", "createdAt");
CREATE INDEX "SampleRequestItem_requestId_idx" ON "SampleRequestItem"("requestId");

ALTER TABLE "SampleRequest" ADD CONSTRAINT "SampleRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SampleRequestItem" ADD CONSTRAINT "SampleRequestItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "SampleRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
