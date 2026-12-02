-- Suivi d'usage de l'outil pro par les architectes (visites et événements).
-- CreateTable
CREATE TABLE "ProVisit" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "device" TEXT NOT NULL DEFAULT '',
    "pages" INTEGER NOT NULL DEFAULT 0,
    "exitPath" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ProVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProEvent" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "visitId" INTEGER,
    "kind" TEXT NOT NULL,
    "path" TEXT NOT NULL DEFAULT '',
    "detail" TEXT NOT NULL DEFAULT '',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProVisit_userId_lastSeenAt_idx" ON "ProVisit"("userId", "lastSeenAt");

-- CreateIndex
CREATE INDEX "ProEvent_userId_at_idx" ON "ProEvent"("userId", "at");

-- CreateIndex
CREATE INDEX "ProEvent_at_idx" ON "ProEvent"("at");

-- AddForeignKey
ALTER TABLE "ProVisit" ADD CONSTRAINT "ProVisit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProEvent" ADD CONSTRAINT "ProEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProEvent" ADD CONSTRAINT "ProEvent_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "ProVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

