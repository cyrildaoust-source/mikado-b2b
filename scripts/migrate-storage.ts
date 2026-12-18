import { pathToFileURL } from "node:url";
import { Prisma, PrismaClient } from "@prisma/client";
import { ensurePrivateBucket, readFile, storeFile } from "../app/services/object-storage.server";
import { assertSupabaseTarget } from "../app/services/supabase-config.server";

type Field = {
  model: Prisma.ModelName;
  key: "id" | "userId" | "vendor";
  bytes: string;
  mime?: "mime" | "logoMime" | "photoMime";
  required?: boolean;
};

export const storageFields: readonly Field[] = [
  { model: "Revision", key: "id", bytes: "pdf" },
  { model: "FirmProfile", key: "userId", bytes: "salesTermsPdf" },
  { model: "FirmProfile", key: "userId", bytes: "logo", mime: "logoMime" },
  { model: "BrandSetting", key: "vendor", bytes: "logo", mime: "logoMime" },
  { model: "MoodImage", key: "id", bytes: "data", mime: "mime", required: true },
  { model: "MoodJournalPage", key: "id", bytes: "data", mime: "mime", required: true },
  { model: "ProjectNoteFile", key: "id", bytes: "data", mime: "mime", required: true },
  { model: "LibraryMaterial", key: "id", bytes: "data", mime: "mime" },
  { model: "QuoteDecision", key: "id", bytes: "termsPdf" },
  { model: "NotebookFile", key: "id", bytes: "data", mime: "mime", required: true },
  { model: "DeliveryIssue", key: "id", bytes: "photo", mime: "photoMime" },
];

type Mode = "--verify" | "--apply";

type FileRow = {
  id: string | number;
  bytes: Uint8Array | null;
  path: string | null;
  mime: string | null;
};

export async function checkFile(kind: string, row: FileRow, mode: Mode) {
  if (row.path !== null) {
    const data = await readFile(row.bytes, row.path);

    if (!data) throw Error("Fichier absent du stockage privé.");

    return { path: row.path, size: data.byteLength };
  }

  if (!row.bytes) throw Error("Fichier obligatoire absent de la base et du stockage privé.");

  if (mode === "--verify") return { path: null, size: row.bytes.byteLength };
  const { path } = await storeFile(kind, row.bytes, row.mime || "application/octet-stream");

  if (!path) throw Error("Stockage Supabase inactif.");

  return { path, size: row.bytes.byteLength };
}

const identifier = (name: string) => Prisma.raw(`"${name.replaceAll('"', '""')}"`);

export async function migrateField(db: Prisma.TransactionClient, field: Field, mode: Mode) {
  const table = identifier(field.model);
  const key = identifier(field.key);
  const bytes = identifier(field.bytes);
  const path = identifier(`${field.bytes}Path`);
  const mime = field.mime ? identifier(field.mime) : Prisma.sql`'application/pdf'::text`;
  const required = field.model === "LibraryMaterial" ? Prisma.sql`"remote" IS NULL` : Prisma.sql`${!!field.required}`;
  const count = { files: 0, bytes: 0, verified: 0, migrated: 0, pending: 0 };

  async function migrateRow(row: FileRow) {
    const checked = await checkFile(field.model.toLowerCase(), row, mode);
    count.files++;
    count.bytes += checked.size;

    if (checked.path) count.verified++;

    if (!row.bytes) return;

    if (mode === "--verify" || !checked.path) {
      count.pending++;

      return;
    }

    // Une mise à jour concurrente du fichier ne doit jamais perdre ses octets.
    const changed = await db.$executeRaw`
      UPDATE ${table} SET ${path} = ${checked.path}, ${bytes} = NULL
      WHERE ${key} = ${row.id}
        AND ${path} IS NOT DISTINCT FROM ${row.path}
        AND ${mime} IS NOT DISTINCT FROM ${row.mime}
        AND encode(sha256(${bytes}), 'hex') = ${checked.path.split("/").at(-1)}`;

    if (changed !== 1) throw Error("Fichier modifié pendant la migration.");
    count.migrated++;
  }

  let after = Prisma.empty;

  for (;;) {
    // Au plus quatre fichiers en mémoire et quatre transferts en parallèle.
    const rows = await db.$queryRaw<FileRow[]>`
      SELECT ${key} AS id, ${bytes} AS bytes, ${path} AS path, ${mime} AS mime
      FROM ${table}
      WHERE (${bytes} IS NOT NULL OR ${path} IS NOT NULL OR ${required}) ${after}
      ORDER BY ${key} LIMIT 4`;

    const last = rows.at(-1);

    if (!last) return count;

    // Terminer les écritures déjà lancées avant de fermer Prisma en cas d’échec.
    const results = await Promise.allSettled(rows.map(migrateRow));

    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }

    after = Prisma.sql`AND ${key} > ${last.id}`;
  }
}

async function main(args: string[]) {
  const mode = args[0] ?? "--verify";

  if (args.length > 1 || (mode !== "--verify" && mode !== "--apply")) {
    console.error("tsx scripts/migrate-storage.ts [--verify | --apply]");
    process.exitCode = 1;

    return;
  }

  let datasourceUrl: string;

  try {
    if (process.env.VERCEL_ENV === "preview") throw Error("Préversion.");
    datasourceUrl = assertSupabaseTarget();
  } catch {
    console.error("Migration refusée. Vérifiez le projet Supabase et les URL de la base cible.");
    process.exitCode = 1;

    return;
  }

  const db = new PrismaClient({ datasourceUrl });
  let pending = 0;

  try {
    await ensurePrivateBucket(false);

    for (const field of storageFields) {
      const name = `${field.model}.${field.bytes}`;

      try {
        const counts = await migrateField(db, field, mode);
        console.log(name, counts);
        pending += counts.pending;
      } catch {
        console.error(`Échec sur ${name}. Vérifiez la base cible, le bucket privé et l’intégrité des fichiers.`);
        process.exitCode = 1;

        return;
      }
    }

    if (pending) {
      console.error(`${pending} fichier(s) à migrer avec --apply.`);
      process.exitCode = 1;
    }
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(() => {
    console.error("Échec de la migration des fichiers.");
    process.exitCode = 1;
  });
}
