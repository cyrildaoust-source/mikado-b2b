-- Journal d'audit indépendant (audit Mikado Pro, constat 46). Additif.
CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "shop" TEXT,
    "actor" TEXT,
    "kind" TEXT NOT NULL,
    "ref" TEXT,
    "detail" TEXT NOT NULL DEFAULT '{}',
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AuditLog_kind_at_idx" ON "AuditLog"("kind", "at");
