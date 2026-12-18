CREATE TABLE "MoodJournalPlan" (
  "id" TEXT PRIMARY KEY,
  "quoteId" INTEGER NOT NULL REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "requestId" TEXT NOT NULL,
  "title" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "MoodJournalPlan_quoteId_requestId_key" ON "MoodJournalPlan" ("quoteId", "requestId");
