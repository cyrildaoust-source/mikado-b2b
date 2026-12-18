CREATE TABLE "MoodJournalEntry" (
  "id" TEXT PRIMARY KEY,
  "quoteId" INTEGER NOT NULL REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "number" INTEGER NOT NULL,
  "requestId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "changes" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "MoodJournalEntry_quoteId_number_key" ON "MoodJournalEntry" ("quoteId", "number");
CREATE UNIQUE INDEX "MoodJournalEntry_quoteId_requestId_key" ON "MoodJournalEntry" ("quoteId", "requestId");

CREATE TABLE "MoodJournalPage" (
  "id" TEXT PRIMARY KEY,
  "entryId" TEXT NOT NULL REFERENCES "MoodJournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "position" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "mime" TEXT NOT NULL DEFAULT 'image/jpeg',
  "data" BYTEA,
  "dataPath" TEXT,
  CHECK ("data" IS NOT NULL OR "dataPath" IS NOT NULL)
);
CREATE UNIQUE INDEX "MoodJournalPage_entryId_position_key" ON "MoodJournalPage" ("entryId", "position");
