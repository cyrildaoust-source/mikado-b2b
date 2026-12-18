import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import db, { lockQuote } from "../db.server";
import type { JournalEntry } from "../domain/project-journal";
import { readFile, storeFile } from "./object-storage.server";

export const moodRevision = (state: string) => createHash("sha256").update(state).digest("hex");

// L'ouverture du projet ne charge ni les images ni leurs chemins privés.
const metadata = {
  id: true,
  number: true,
  title: true,
  changes: true,
  createdAt: true,
  pages: { orderBy: { position: "asc" }, select: { title: true } },
} as const satisfies Prisma.MoodJournalEntrySelect;

function entry(row: Prisma.MoodJournalEntryGetPayload<{ select: typeof metadata }>): JournalEntry {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    pages: row.pages.map((page) => page.title),
  };
}

export async function listJournal(quoteId: number): Promise<JournalEntry[]> {
  const rows = await db.moodJournalEntry.findMany({
    where: { quoteId },
    orderBy: { number: "asc" },
    select: metadata,
  });
  return rows.map(entry);
}

export async function findJournalRequest(
  quoteId: number,
  requestId: string,
  tx: Prisma.TransactionClient = db,
): Promise<JournalEntry | null> {
  const row = await tx.moodJournalEntry.findUnique({
    where: { quoteId_requestId: { quoteId, requestId } },
    select: metadata,
  });
  return row ? entry(row) : null;
}

export async function getJournalImage(quoteId: number, entryId: string, index: number) {
  if (!Number.isInteger(index) || index < 0 || index > 2_147_483_647) return null;
  const page = await db.moodJournalPage.findFirst({
    where: { entryId, position: index, entry: { quoteId } },
    select: { data: true, dataPath: true },
  });
  return page ? readFile(page.data, page.dataPath) : null;
}

type NewEntry = {
  title: string;
  changes: string;
  requestId: string;
  revision: string;
  quoteState: string;
  ownerId: number | null;
};

export async function saveJournalEntry(
  quoteId: number,
  input: NewEntry,
  images: { title: string; data: Buffer }[],
): Promise<JournalEntry> {
  if (!images.length || images.some((image) => !image.data.length)) throw Error("Planche vide.");

  // Ne pas bloquer l'édition du devis pendant les transferts vers le stockage privé.
  const pages: Prisma.MoodJournalPageCreateManyEntryInput[] = [];
  for (let start = 0; start < images.length; start += 4) {
    const batch = await Promise.all(
      images.slice(start, start + 4).map(async ({ title, data }, offset) => {
        const stored = await storeFile("moodjournalpage", data, "image/jpeg");
        return { position: start + offset, title, data: stored.bytes, dataPath: stored.path };
      }),
    );
    pages.push(...batch);
  }

  return db.$transaction(async (tx) => {
    await lockQuote(tx, quoteId);
    // Deux envois de la même étape peuvent avoir terminé le rendu en parallèle.
    const previous = await findJournalRequest(quoteId, input.requestId, tx);
    if (previous) return previous;
    const quote = await tx.quote.findUnique({
      where: { id: quoteId },
      select: { ownerId: true, state: true, status: true, moodBoard: { select: { state: true } } },
    });
    if (!quote) throw new Response("Devis introuvable", { status: 404 });
    if (
      quote.status === "archived" ||
      quote.status === "deleted" ||
      quote.ownerId !== input.ownerId ||
      quote.state !== input.quoteState ||
      !quote.moodBoard ||
      moodRevision(quote.moodBoard.state) !== input.revision
    ) {
      throw Response.json({ error: "Le devis a changé. Rechargez la page." }, { status: 409 });
    }

    const last = await tx.moodJournalEntry.findFirst({
      where: { quoteId },
      orderBy: { number: "desc" },
      select: { number: true },
    });
    const saved = await tx.moodJournalEntry.create({
      data: {
        quoteId,
        number: (last?.number ?? 0) + 1,
        requestId: input.requestId,
        title: input.title,
        changes: input.changes,
        pages: { createMany: { data: pages } },
      },
      select: metadata,
    });
    return entry(saved);
  });
}
