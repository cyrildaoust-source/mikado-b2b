import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { Prisma } from "@prisma/client";
import db from "../../app/db.server";
import { readFile } from "../../app/services/object-storage.server";
import { migrateField, storageFields } from "../../scripts/migrate-storage";
import { storage } from "../supabase-storage";

const pdf = new TextEncoder().encode("%PDF-1.7\n");
const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x80, 0xff, 0xd9]);

test("un échec termine le lot en cours, puis la reprise ne migre que les fichiers restants", async (t) => {
  const http = storage(t);
  let active = 0;
  let peak = 0;

  for (let i = 0; i < 4; i++) {
    http.mock.mockImplementationOnce(async () => {
      active++;
      peak = Math.max(peak, active);
      await setImmediate();
      active--;

      return Response.json({ id: "test-files", public: i === 0 });
    }, i);
  }

  const field = storageFields.find((f) => f.model === "Revision");
  assert.ok(field);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`CREATE TEMP TABLE "Revision" (id integer PRIMARY KEY, pdf bytea, "pdfPath" text) ON COMMIT DROP`;
    await tx.$executeRaw`SET LOCAL search_path TO pg_temp`;
    await tx.$executeRaw`INSERT INTO "Revision" (id, pdf) SELECT i, convert_to(i::text, 'UTF8') FROM generate_series(1, 11) i`;
    await assert.rejects(migrateField(tx, field, "--apply"), /privé/);
    assert.equal(peak, 4);
    assert.equal(active, 0);

    const done = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM "Revision" WHERE pdf IS NULL AND "pdfPath" IS NOT NULL ORDER BY id`;

    assert.deepEqual(done, [{ id: 2 }, { id: 3 }, { id: 4 }]);

    const total = { files: 11, bytes: 13, verified: 11, migrated: 0, pending: 0 };
    assert.deepEqual(await migrateField(tx, field, "--verify"), { ...total, verified: 3, pending: 8 });
    assert.deepEqual(await migrateField(tx, field, "--apply"), { ...total, migrated: 8 });
    assert.deepEqual(await migrateField(tx, field, "--verify"), total);
  });
});

test("migration des fichiers sur PostgreSQL, reprise et pagination des clés entières et texte", async (t) => {
  const http = storage(t);
  await db.$transaction(async (tx) => {
    // Les autres tests ont leurs propres fichiers dans le même schéma.
    for (const model of new Set(storageFields.map((f) => f.model))) {
      const table = Prisma.raw(`"${model}"`);
      await tx.$executeRaw`CREATE TEMP TABLE ${table} ON COMMIT DROP AS SELECT * FROM ${table} WITH NO DATA`;
    }

    await tx.$executeRaw`SET LOCAL search_path TO pg_temp`;

    const [checksum] = await tx.$queryRaw<{ hex: string }[]>`
      SELECT encode(pg_catalog.sha256(${photo}), 'hex') AS hex`;

    assert.equal(checksum.hex, createHash("sha256").update(photo).digest("hex"));
    await tx.$executeRaw`INSERT INTO "Revision" (id, pdf) VALUES (10, ${pdf}), (2, ${pdf}), (3, NULL)`;
    await tx.$executeRaw`INSERT INTO "FirmProfile" ("userId", "salesTermsPdf", logo, "logoMime")
      VALUES (1, ${pdf}, ${photo}, 'image/jpeg')`;
    await tx.$executeRaw`INSERT INTO "BrandSetting" (vendor, logo, "logoMime")
      VALUES ('Atelier', ${photo}, 'image/jpeg'), ('L''autre', ${photo}, NULL)`;
    await tx.$executeRaw`INSERT INTO "MoodImage" (id, data, mime)
      VALUES ('image-2', ${photo}, 'image/jpeg'), ('image-10', ${photo}, 'image/jpeg')`;
    await tx.$executeRaw`INSERT INTO "MoodJournalPage" (id, data, mime) VALUES ('planche', ${photo}, 'image/jpeg')`;
    await tx.$executeRaw`INSERT INTO "ProjectNoteFile" (id, data, mime) VALUES ('note', ${pdf}, 'application/pdf')`;
    await tx.$executeRaw`INSERT INTO "NotebookFile" (id, data, mime) VALUES ('carnet', ${photo}, 'image/jpeg')`;
    await tx.$executeRaw`INSERT INTO "LibraryMaterial" (id, mime, remote, data)
      VALUES ('lien', 'image/jpeg', 'https://example.com', NULL), ('matière', 'image/jpeg', NULL, ${photo})`;
    await tx.$executeRaw`INSERT INTO "QuoteDecision" (id, "termsPdf") VALUES (8, ${pdf})`;
    await tx.$executeRaw`INSERT INTO "DeliveryIssue" (id, photo, "photoMime") VALUES (4, ${photo}, 'image/jpeg')`;

    const pairs = new Set(["Revision", "MoodImage", "BrandSetting"]);

    for (const field of storageFields) {
      const count = pairs.has(field.model) ? 2 : 1;
      const before = await migrateField(tx, field, "--verify");
      assert.equal(before.pending, count);
      assert.equal(before.verified, 0);
    }

    assert.equal(http.mock.callCount(), 0);

    for (const field of storageFields) {
      const count = pairs.has(field.model) ? 2 : 1;
      const applied = await migrateField(tx, field, "--apply");
      assert.equal(applied.migrated, count);
      assert.equal(applied.verified, count);
      const again = await migrateField(tx, field, "--apply");
      assert.equal(again.migrated, 0);
      assert.equal(again.verified, count);
      const verified = await migrateField(tx, field, "--verify");
      assert.equal(verified.pending, 0);
      assert.equal(verified.verified, count);
    }

    const files = await tx.$queryRaw<{ data: Uint8Array | null; path: string }[]>`
      SELECT pdf AS data, "pdfPath" AS path FROM "Revision" WHERE id = 2 UNION ALL
      SELECT data, "dataPath" FROM "MoodImage" WHERE id = 'image-10'`;

    assert.equal(files.length, 2);

    for (const file of files) {
      assert.equal(file.data, null);
      assert.deepEqual(await readFile(null, file.path), file.path.includes("/revision/") ? pdf : photo);
    }

    const notebook = storageFields.find((f) => f.model === "NotebookFile");
    assert.ok(notebook);
    await tx.$executeRaw`UPDATE "NotebookFile" SET data = ${photo}, "dataPath" = NULL WHERE id = 'carnet'`;
    http.mock.mockImplementationOnce(async () => {
      await tx.$executeRaw`UPDATE "NotebookFile" SET data = ${pdf} WHERE id = 'carnet'`;

      return Response.json({ id: "test-files", public: false });
    });
    await assert.rejects(migrateField(tx, notebook, "--apply"), /modifié/);

    const [modified] = await tx.$queryRaw<{ data: Uint8Array; dataPath: string | null }[]>`
      SELECT data, "dataPath" FROM "NotebookFile" WHERE id = 'carnet'`;

    assert.deepEqual(modified, { data: pdf, dataPath: null });
    await tx.$executeRaw`INSERT INTO "NotebookFile" (id, mime) VALUES ('vide', 'image/jpeg')`;
    await assert.rejects(migrateField(tx, notebook, "--verify"), /obligatoire absent/);
  });
});
