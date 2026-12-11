-- Visites au showroom (11/12/2026). Table neuve, rien d'existant ne change.
CREATE TABLE "ShowroomVisit" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "quoteId" INTEGER,
    "day" TIMESTAMP(3) NOT NULL,
    "moment" TEXT NOT NULL DEFAULT 'matin',
    "people" INTEGER NOT NULL DEFAULT 2,
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'requested',
    "time" TEXT NOT NULL DEFAULT '',
    "answer" TEXT NOT NULL DEFAULT '',
    "items" TEXT NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "ShowroomVisit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ShowroomVisit_userId_day_idx" ON "ShowroomVisit"("userId", "day");
CREATE INDEX "ShowroomVisit_status_day_idx" ON "ShowroomVisit"("status", "day");

ALTER TABLE "ShowroomVisit" ADD CONSTRAINT "ShowroomVisit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShowroomVisit" ADD CONSTRAINT "ShowroomVisit_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE SET NULL ON UPDATE CASCADE;
