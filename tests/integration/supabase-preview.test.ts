import test from "node:test";
import assert from "node:assert/strict";
import db from "../../app/db.server";
import { assertEmptyPreview } from "../../scripts/supabase-preview";

test("l’initialisation de la préversion accepte les seuls paliers et l’historique Prisma", async () => {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE TEMP TABLE "ArchitectClass" (id int) ON COMMIT DROP`;
    await tx.$executeRaw`SET LOCAL search_path TO pg_temp`;
    await tx.$executeRaw`CREATE TEMP TABLE "_prisma_migrations" (id int) ON COMMIT DROP`;
    await tx.$executeRaw`CREATE TEMP TABLE "Quote" (id int) ON COMMIT DROP`;
    await tx.$executeRaw`CREATE TEMP TABLE "AuditLog" (id int) ON COMMIT DROP`;
    await tx.$executeRaw`INSERT INTO "ArchitectClass" SELECT generate_series(1,5)`;
    await tx.$executeRaw`INSERT INTO "_prisma_migrations" VALUES (1)`;
    await assertEmptyPreview(tx);
    await tx.$executeRaw`INSERT INTO "AuditLog" VALUES (1)`;
    await assert.rejects(assertEmptyPreview(tx), /MIKADO_PREVIEW_OCCUPIED/);
  });
});
