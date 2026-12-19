import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import db, { lockQuote } from "../db.server";
import { journalTitleKey, type JournalEntry } from "../domain/project-journal";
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

export async function listJournal(quoteId: number, tx: Prisma.TransactionClient = db): Promise<JournalEntry[]> {
  const rows = await tx.moodJournalEntry.findMany({
    where: { quoteId },
    orderBy: { number: "asc" },
    select: metadata,
  });
  return rows.map(entry);
}

// La liste de présentation ne lit jamais cette table, même si le projet est partagé.
export async function listJournalPlans(quoteId: number, tx: Prisma.TransactionClient = db) {
  const rows = await tx.moodJournalPlan.findMany({
    where: { quoteId, title: { not: null } },
    select: { id: true, title: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.flatMap(({ id, title }) => title === null ? [] : [{ id, title }]);
}

// Une étape réalisée pendant la lecture doit apparaître dans une seule des deux listes.
export async function projectJournal(quoteId: number) {
  return db.$transaction(async (tx) => ({
    journal: await listJournal(quoteId, tx),
    plans: await listJournalPlans(quoteId, tx),
  }), { isolationLevel: "RepeatableRead" });
}

function conflict() {
  return Response.json({ error: "Le devis a changé. Rechargez la page." }, { status: 409 });
}

function unavailable() {
  return Response.json({
    error: "Cette étape a déjà été réalisée ou retirée. Actualisez le journal.",
  }, { status: 409 });
}

async function lockJournal(tx: Prisma.TransactionClient, quoteId: number, ownerId: number | null) {
  await lockQuote(tx, quoteId);
  const quote = await tx.quote.findUnique({
    where: { id: quoteId },
    select: { ownerId: true, status: true },
  });
  if (!quote) throw new Response("Devis introuvable", { status: 404 });
  if (quote.ownerId !== ownerId || quote.status === "archived" || quote.status === "deleted")
    throw conflict();
}

// Avant le rendu pour éviter une capture inutile, puis sous le verrou du devis
// pour bloquer aussi les envois simultanés depuis deux onglets.
export async function checkJournalTitle(
  quoteId: number,
  input: { title: string; planId?: string },
  tx: Prisma.TransactionClient = db,
) {
  const plans = await listJournalPlans(quoteId, tx);
  if (input.planId && plans.find((p) => p.id === input.planId)?.title !== input.title)
    throw unavailable();
  const entries = await tx.moodJournalEntry.findMany({ where: { quoteId }, select: { title: true } });
  const key = journalTitleKey(input.title);
  if (
    plans.some((p) => p.id !== input.planId && journalTitleKey(p.title) === key) ||
    entries.some((e) => journalTitleKey(e.title) === key)
  ) throw Response.json({ error: "Ce nom d’étape est déjà utilisé dans ce projet." }, { status: 409 });
}

export async function planJournalStep(
  quoteId: number,
  input: { title: string; requestId: string; ownerId: number | null },
) {
  return db.$transaction(async (tx) => {
    await lockJournal(tx, quoteId, input.ownerId);
    const { requestId, title } = input;
    const previous = await tx.moodJournalPlan.findUnique({
      where: { quoteId_requestId: { quoteId, requestId } },
      select: { id: true },
    });
    if (previous) return false;
    await checkJournalTitle(quoteId, { title }, tx);
    await tx.moodJournalPlan.create({ data: { quoteId, requestId, title } });
    return true;
  });
}

async function closePlan(tx: Prisma.TransactionClient, quoteId: number, planId: string) {
  // Ne garder que la clé de la requête initiale, même en cas de nouvel envoi après retrait.
  const result = await tx.moodJournalPlan.updateMany({
    where: { quoteId, id: planId },
    data: { title: null },
  });
  if (!result.count) throw unavailable();
}

export async function cancelJournalPlan(quoteId: number, planId: string, ownerId: number | null) {
  return db.$transaction(async (tx) => {
    await lockJournal(tx, quoteId, ownerId);
    await closePlan(tx, quoteId, planId);
  });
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
  planId?: string;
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
    await lockJournal(tx, quoteId, input.ownerId);
    // Deux envois de la même étape peuvent avoir terminé le rendu en parallèle.
    const previous = await findJournalRequest(quoteId, input.requestId, tx);
    if (previous) return previous;
    const quote = await tx.quote.findUnique({
      where: { id: quoteId },
      select: { state: true, moodBoard: { select: { state: true } } },
    });
    if (!quote) throw new Response("Devis introuvable", { status: 404 });
    if (
      quote.state !== input.quoteState ||
      !quote.moodBoard ||
      moodRevision(quote.moodBoard.state) !== input.revision
    ) {
      throw conflict();
    }
    await checkJournalTitle(quoteId, input, tx);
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
    if (input.planId) await closePlan(tx, quoteId, input.planId);
    return entry(saved);
  });
}
