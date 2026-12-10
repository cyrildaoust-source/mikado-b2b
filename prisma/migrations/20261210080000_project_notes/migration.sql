-- Carnet du projet (Cyril, 10/12/2026) : notes, photos et pièces jointes. Tables neuves, rien d'existant ne change.
-- CreateTable
CREATE TABLE "ProjectNote" (
    "id" TEXT NOT NULL,
    "quoteId" INTEGER NOT NULL,
    "authorId" INTEGER,
    "text" TEXT NOT NULL DEFAULT '',
    "room" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectNoteFile" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "quoteId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectNoteFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectNote_quoteId_createdAt_idx" ON "ProjectNote"("quoteId", "createdAt");

-- CreateIndex
CREATE INDEX "ProjectNoteFile_noteId_idx" ON "ProjectNoteFile"("noteId");

-- CreateIndex
CREATE INDEX "ProjectNoteFile_quoteId_idx" ON "ProjectNoteFile"("quoteId");

-- AddForeignKey
ALTER TABLE "ProjectNote" ADD CONSTRAINT "ProjectNote_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectNote" ADD CONSTRAINT "ProjectNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectNoteFile" ADD CONSTRAINT "ProjectNoteFile_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "ProjectNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

