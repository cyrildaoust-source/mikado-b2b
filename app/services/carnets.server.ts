import type { Prisma } from "@prisma/client";
import type { FormValue } from "../domain/form-value";
import type { JsonInput } from "../domain/json-tree";
import db from "../db.server";
import type { Context } from "./context.server";
import {
  MAX_FILES,
  MAX_PAGES,
  PAGE_H,
  encodePage,
  PAGE_W,
  cleanTitle,
  emptyPage,
  newId,
  photoIds,
  round1,
  type Item,
  type PageContent,
  type Paper,
} from "../domain/carnet";
import { parsePage, readPage } from "../domain/carnet-schema";
import { FILE_MAX_BYTES, acceptedType, contentMatches, fileKind, safeName } from "../domain/notebook";
import { MAX_UPLOADS } from "../domain/moodboard";
import { imageSize } from "./image-size";
import { saveMoodImage } from "./mood-image.server";
import { readFile, storeFile } from "./object-storage.server";
import { KeyedError } from "../lib/keyed-error";
import { jeton } from "../design/jetons";
import { isUniqueViolation } from "./errors.server";

export type Who = {
  userId: number | null;
  owners: number[] | null;
  admin: boolean;
};

export function whoOf(c: Context): Who {
  const u = c.user;
  if (!u || u.id === 0) return { userId: null, owners: null, admin: true };
  if (u.role === "admin") return { userId: u.id, owners: [u.id], admin: true };
  return { userId: u.id, owners: u.team?.length ? u.team : [u.id], admin: false };
}

export function visibleWhere(who: Who): Prisma.NotebookWhereInput {
  if (who.owners === null) return {};
  if (who.admin) return { OR: [{ ownerId: { in: who.owners } }, { quoteId: { not: null } }] };
  return { OR: [{ ownerId: { in: who.owners } }, { quote: { ownerId: { in: who.owners } } }] };
}

/** Devis auxquels on peut rattacher un carnet : ceux qu'on voit, archivés compris. */
function quoteWhere(who: Who, shop: string): Prisma.QuoteWhereInput {
  const base: Prisma.QuoteWhereInput = { shop };
  if (who.owners === null || who.admin) return base;
  return { ...base, ownerId: { in: who.owners } };
}

const notFound = () => new Response("Carnet introuvable", { status: 404 });

export async function assertNotebook(who: Who, id: string) {
  const n = await db.notebook.findFirst({ where: { id, ...visibleWhere(who) }, select: { id: true } });
  if (!n) throw notFound();
}

const quoteSelect = { id: true, number: true, title: true, customer: true, status: true } as const;

/**
 * Filtre de la liste des carnets : rattachés à un devis ou non, et recherche
 * dans le titre et le projet (« Voir plus », 14/12/2026 : la recherche se fait
 * dans la base, plus dans la page).
 */
export function notebookWhere(
  who: Who,
  opts: { quoteId?: number; unattached?: boolean; linked?: boolean; search?: string } = {},
): Prisma.NotebookWhereInput {
  const and: Prisma.NotebookWhereInput[] = [visibleWhere(who)];
  if (opts.quoteId) and.push({ quoteId: opts.quoteId });
  if (opts.unattached) and.push({ quoteId: null });
  if (opts.linked) and.push({ quoteId: { not: null } });
  const q = opts.search?.trim().slice(0, 100);
  if (q) {
    const has = { contains: q, mode: "insensitive" as const };
    and.push({
      OR: [
        { title: has },
        { quote: { title: has } },
        { quote: { number: has } },
        { quote: { customer: has } },
      ],
    });
  }
  return { AND: and };
}

/** Comptes des onglets de la liste des carnets, pour la recherche en cours. */
export async function countNotebooks(who: Who, search = "") {
  const [all, free] = await Promise.all([
    db.notebook.count({ where: notebookWhere(who, { search }) }),
    db.notebook.count({ where: notebookWhere(who, { search, unattached: true }) }),
  ]);
  return { all, free, linked: all - free };
}

/** Carnets visibles, le plus récent en tête, avec la première page pour l'aperçu. */
export async function listNotebooks(
  who: Who,
  opts: { quoteId?: number; unattached?: boolean; linked?: boolean; search?: string; take?: number } = {},
) {
  const where = notebookWhere(who, opts);
  const rows = await db.notebook.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: opts.take ?? 300,
    select: {
      id: true,
      title: true,
      createdAt: true,
      updatedAt: true,
      ownerId: true,
      owner: { select: { name: true } },
      quote: { select: quoteSelect },
      _count: { select: { pages: true } },
      pages: { orderBy: { position: "asc" }, take: 1, select: { content: true, updatedAt: true } },
    },
  });
  return rows.map(({ pages, owner, _count, ...n }) => {
    const first = pages[0];
    const cover = first ? readPage(first.content) : emptyPage();
    // La liste ne transporte jamais les données d'édition d'un tableau.
    if (cover.scene) cover.scene.elements = [];
    else if (first?.content.length >= 400_000) cover.items = [];
    const last = first && first.updatedAt > n.updatedAt ? first.updatedAt : n.updatedAt;
    return {
      ...n,
      author: owner?.name ?? "",
      pageCount: _count.pages,
      cover,
      createdAt: n.createdAt.toISOString(),
      updatedAt: last.toISOString(),
    };
  });
}
export type NotebookCard = Awaited<ReturnType<typeof listNotebooks>>[number];

export async function createNotebook(who: Who, opts: { title?: FormValue; quoteId?: number | null; shop: string }) {
  let quoteId: number | null = null;
  if (opts.quoteId) {
    const q = await db.quote.findFirst({ where: { id: opts.quoteId, ...quoteWhere(who, opts.shop) }, select: { id: true } });
    if (!q) throw Error("Ce devis n'est pas accessible.");
    quoteId = q.id;
  }
  return db.notebook.create({
    data: {
      ownerId: who.userId,
      quoteId,
      title: cleanTitle(opts.title),
      pages: { create: { position: 0, content: JSON.stringify(emptyPage()) } },
    },
    select: { id: true },
  });
}

export async function getNotebook(who: Who, id: string) {
  const n = await db.notebook.findFirst({
    where: { id, ...visibleWhere(who) },
    select: {
      id: true,
      title: true,
      createdAt: true,
      updatedAt: true,
      ownerId: true,
      owner: { select: { name: true } },
      quote: { select: quoteSelect },
      pages: { orderBy: { position: "asc" }, select: { id: true, content: true, version: true } },
      files: {
        orderBy: { createdAt: "asc" },
        select: { id: true, kind: true, mime: true, name: true, size: true, width: true, height: true },
      },
    },
  });
  if (!n) throw notFound();
  const { owner, pages, ...rest } = n;
  return {
    ...rest,
    author: owner?.name ?? "",
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
    // Une page mal formée ne doit pas être remplacée par une feuille vide.
    pages: pages.map((p) => ({ id: p.id, version: p.version, content: p.content ? parsePage(p.content) : emptyPage() })),
  };
}
export type NotebookView = Awaited<ReturnType<typeof getNotebook>>;
export type NotebookFileView = NotebookView["files"][number];

const touch = (id: string) => db.notebook.update({ where: { id }, data: { updatedAt: new Date() } });

export async function renameNotebook(who: Who, id: string, title: FormValue | JsonInput) {
  await assertNotebook(who, id);
  await db.notebook.update({ where: { id }, data: { title: cleanTitle(title) } });
}

export async function attachNotebook(who: Who, id: string, quoteId: number | null, shop: string) {
  await assertNotebook(who, id);
  if (quoteId !== null) {
    const q = await db.quote.findFirst({ where: { id: quoteId, ...quoteWhere(who, shop) }, select: { id: true } });
    if (!q) throw Error("Ce devis n'est pas accessible.");
  }
  await db.notebook.update({ where: { id }, data: { quoteId } });
}

export async function deleteNotebook(who: Who, id: string) {
  await assertNotebook(who, id);
  await db.notebook.delete({ where: { id } });
}

export async function attachableQuotes(who: Who, shop: string) {
  return db.quote.findMany({
    where: quoteWhere(who, shop),
    orderBy: { updatedAt: "desc" },
    take: 300,
    select: { id: true, number: true, title: true, customer: true },
  });
}

/* ——— Pages ——— */

/** Insère à l'indice voulu, après une autre page ou à la fin du carnet. */
async function insertPage(
  tx: Prisma.TransactionClient,
  id: string,
  position: number | { after: string } | null,
  data: { id?: string; content: string },
  copy = false,
) {
  const pages = await tx.notebookPage.findMany({
    where: { notebookId: id },
    orderBy: { position: "asc" },
    select: { id: true, position: true },
  });
  if (data.id) {
    const index = pages.findIndex((p) => p.id === data.id);
    if (index >= 0) {
      // Si la réponse s'est perdue, retrouver la même copie sans la réécrire.
      if (copy) {
        const existing = await tx.notebookPage.findUnique({
          where: { id: data.id, notebookId: id },
          select: { version: true, content: true },
        });
        if (existing?.content === data.content) return { id: data.id, index, version: existing.version };
      }
      throw Error("Cette page existe déjà.");
    }
  }
  if (pages.length >= MAX_PAGES) throw new KeyedError("{n} pages au plus par carnet.", { n: MAX_PAGES });
  const index = position && typeof position === "object"
    ? pages.findIndex((p) => p.id === position.after) + 1 || null
    : position;
  const at = index === null || index < 0 || index > pages.length ? pages.length : index;
  for (const p of pages.slice(at).reverse())
    await tx.notebookPage.update({ where: { id: p.id }, data: { position: p.position + 1 } });
  const page = await tx.notebookPage.create({
    data: { ...data, notebookId: id, position: (pages[at - 1]?.position ?? -1) + 1 },
    select: { id: true, version: true },
  });
  await tx.notebook.update({ where: { id }, data: { updatedAt: new Date() } });
  return { ...page, index: at };
}

export async function addPage(who: Who, id: string, after: string | null, paper: Paper) {
  await assertNotebook(who, id);
  return db.$transaction(async (tx) => {
    const content = emptyPage(paper);
    const page = await insertPage(tx, id, after ? { after } : null, { content: JSON.stringify(content) });
    return { ...page, content };
  });
}

export async function deletePage(who: Who, id: string, pageId: string) {
  await assertNotebook(who, id);
  const count = await db.notebookPage.count({ where: { notebookId: id } });
  if (count <= 1) throw Error("Un carnet garde au moins une page.");
  await db.notebookPage.deleteMany({ where: { id: pageId, notebookId: id } });
  await touch(id);
}

/**
 * « Annuler » après la suppression d'une page : elle revient à sa place, avec
 * son identifiant, pour que l'historique d'annulation de la page reste valable.
 */
export async function restorePage(who: Who, id: string, pageId: string, index: number, raw: FormValue | JsonInput, copy = false) {
  await assertNotebook(who, id);
  if (!/^[a-z0-9]{20,40}$/.test(pageId)) throw Error("Page inconnue.");
  const json = await checkedPage(id, raw);
  const safeIndex = Number.isInteger(index) ? index : null;
  return db.$transaction((tx) => insertPage(tx, id, safeIndex, { id: pageId, content: json }, copy));
}

/** Contenu d'une page relu, borné, et dont chaque photo existe dans ce carnet. */
async function checkedPage(id: string, raw: FormValue | JsonInput) {
  const content = parsePage(raw);
  const json = encodePage(content);

  if (!json) throw Error("Cette page est trop chargée : continuez sur une nouvelle page.");
  const photos = [...new Set(photoIds(content))];
  if (photos.length) {
    const known = await db.notebookFile.count({ where: { notebookId: id, kind: "photo", id: { in: photos } } });
    if (known !== photos.length) throw Error("Une photo de la page n'existe plus. Rechargez le carnet.");
  }
  return json;
}

export class Conflict extends KeyedError {
  constructor(readonly page: { id: string; version: number; content: PageContent }) {
    super("Cette page a été modifiée sur un autre appareil. Rechargez le carnet pour la voir.");
  }
}

/** Relit l'original et place la copie juste après. Les anciens clients sans
 * identifiant de copie attendent leur version en fin de carnet. */
export async function keepBothPages(who: Who, id: string, pageId: string, raw: FormValue | JsonInput, copyId?: string) {
  await assertNotebook(who, id);
  if (copyId !== undefined && (copyId === pageId || !/^[a-z0-9]{20,40}$/.test(copyId))) throw Error("Page inconnue.");
  const content = await checkedPage(id, raw);
  return db.$transaction(async (tx) => {
    const original = await tx.notebookPage.findFirst({
      where: { id: pageId, notebookId: id },
      select: { id: true, version: true, content: true },
    });
    if (!original) throw Error("Cette page a été supprimée. Rechargez le carnet.");
    const copy = await insertPage(tx, id, copyId ? { after: pageId } : null, { id: copyId, content }, true);
    return { original: { ...original, content: readPage(original.content) }, copy };
  });
}

/**
 * Enregistre une page. `version` est celle que le navigateur a lue : si un
 * autre appareil a enregistré entre-temps, rien n'est écrasé.
 */
export async function savePage(who: Who, id: string, pageId: string, version: number, raw: FormValue | JsonInput) {
  await assertNotebook(who, id);
  const json = await checkedPage(id, raw);
  const done = await db.notebookPage.updateMany({
    where: { id: pageId, notebookId: id, version },
    data: { content: json, version: { increment: 1 } },
  });
  if (!done.count) {
    const current = await db.notebookPage.findFirst({
      where: { id: pageId, notebookId: id },
      select: { id: true, version: true, content: true },
    });
    if (!current) throw Error("Cette page a été supprimée. Rechargez le carnet.");
    if (current.content === json) return { version: current.version };
    throw new Conflict({ ...current, content: readPage(current.content) });
  }
  await touch(id);
  return { version: version + 1 };
}

const fileSelect = { id: true, kind: true, mime: true, name: true, size: true, width: true, height: true } as const;

export async function addFile(who: Who, id: string, file: File) {
  await assertNotebook(who, id);
  const mime = acceptedType(file.name);
  if (!mime)
    throw Error("Format non accepté. Photos, PDF, Word, Excel, PowerPoint, DWG, DXF, SketchUp, texte ou zip.");
  if (file.size > FILE_MAX_BYTES) throw new KeyedError("« {name} » dépasse 4 Mo.", { name: safeName(file.name) });
  if (file.size === 0) throw new KeyedError("« {name} » est vide.", { name: safeName(file.name) });
  if ((await db.notebookFile.count({ where: { notebookId: id } })) >= MAX_FILES)
    throw new KeyedError("Ce carnet est plein ({n} photos et documents).", { n: MAX_FILES });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!contentMatches(bytes, mime))
    throw new KeyedError("« {name} » est illisible ou n'est pas du format annoncé.", { name: safeName(file.name) });
  const kind = fileKind(mime);
  const size = kind === "photo" ? imageSize(bytes, mime) : null;
  if (kind === "photo" && !size) throw Error("Photo illisible.");
  const stored = await storeFile("notebookfile", bytes, mime);
  const created = await db.notebookFile.create({
    data: {
      notebookId: id,
      kind,
      mime,
      name: safeName(file.name),
      size: bytes.length,
      data: stored.bytes,
      dataPath: stored.path,
      width: size?.width ?? null,
      height: size?.height ?? null,
    },
    select: fileSelect,
  });
  await touch(id);
  return created;
}

export async function deleteFile(who: Who, id: string, fileId: string) {
  await assertNotebook(who, id);
  const pages = await db.notebookPage.findMany({ where: { notebookId: id }, select: { content: true } });
  if (pages.some((p) => photoIds(readPage(p.content)).includes(fileId)))
    throw Error("Cette photo est encore sur une page : retirez-la de la page.");
  await db.notebookFile.deleteMany({ where: { id: fileId, notebookId: id } });
}

export async function getFile(who: Who, id: string, fileId: string) {
  await assertNotebook(who, id);

  const file = await db.notebookFile.findFirst({
    where: { id: fileId, notebookId: id },
    select: { data: true, dataPath: true, mime: true, name: true },
  });

  if (!file) return null;
  const data = await readFile(file.data, file.dataPath);

  return data ? { data, mime: file.mime, name: file.name } : null;
}

export async function photoToMoodBoard(who: Who, id: string, fileId: string, shop: string) {
  await assertNotebook(who, id);
  const n = await db.notebook.findUnique({ where: { id }, select: { quoteId: true } });
  if (!n?.quoteId) throw Error("Rattachez d'abord le carnet à un projet.");
  if (!(await db.quote.findFirst({ where: { id: n.quoteId, ...quoteWhere(who, shop) }, select: { id: true } })))
    throw Error("Ce projet n'est plus accessible depuis ce carnet.");
  const f = await db.notebookFile.findFirst({ where: { id: fileId, notebookId: id } });
  if (!f || f.kind !== "photo") throw Error("Photo introuvable.");
  if ((await db.moodImage.count({ where: { quoteId: n.quoteId } })) >= MAX_UPLOADS)
    throw new KeyedError("Le mood board a déjà {n} photos ajoutées.", { n: MAX_UPLOADS });
  const bytes = await readFile(f.data, f.dataPath);

  if (!bytes) throw Error("Photo introuvable.");
  await saveMoodImage(n.quoteId, bytes, {
    mime: f.mime,
    width: f.width ?? 1,
    height: f.height ?? 1,
    name: f.name,
  });
}

const LEGACY_DATE = new Intl.DateTimeFormat("fr-BE", {
  timeZone: "Europe/Brussels",
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

function textHeight(text: string, size: number, width: number) {
  const perLine = Math.max(10, Math.floor(width / (size * 0.52)));
  const lines = text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
  return lines * size * 1.35;
}

type LegacyNote = {
  text: string;
  room: string;
  createdAt: Date;
  files: { id: string; kind: string; width: number | null; height: number | null }[];
};

export function legacyPages(notes: LegacyNote[], photoId: (oldId: string) => string): PageContent[] {
  const pages: PageContent[] = [];
  let page = emptyPage("lines");
  let y = 70;
  const M = 70,
    W = PAGE_W - 2 * M;
  const flush = () => {
    pages.push(page);
    page = emptyPage("lines");
    y = 70;
  };
  const put = (it: Item, h: number) => {
    if (y + h > PAGE_H - 60 && page.items.length) flush();
    // SAFETY: seule la position y change, l'élément garde son type.
    page.items.push({ ...it, y: round1(y) } as Item);
    y += h;
  };
  for (const n of [...notes].sort((a, b) => +a.createdAt - +b.createdAt)) {
    const head = LEGACY_DATE.format(n.createdAt) + (n.room ? ` · ${n.room}` : "");
    put({ t: "text", id: newId(), x: M, y: 0, w: W, size: 20, color: jeton("--mikado"), text: head.charAt(0).toUpperCase() + head.slice(1) }, 40);
    if (n.text) {
      const size = 26;
      const h = textHeight(n.text, size, W);
      // Un texte plus haut qu'une page reste entier : il déborde plutôt que de se couper.
      put({ t: "text", id: newId(), x: M, y: 0, w: W, size, color: jeton("--couleur-1d1d1f"), text: n.text }, h + 16);
    }
    const photos = n.files.filter((f) => f.kind === "photo");
    for (let i = 0; i < photos.length; i += 2) {
      const row = photos.slice(i, i + 2);
      const cw = (W - 20) / 2;
      const hs = row.map((f) => Math.min(cw * ((f.height || 3) / (f.width || 4)), 560));
      const h = Math.max(...hs);
      if (y + h > PAGE_H - 60 && page.items.length) flush();
      row.forEach((f, k) => {
        const w = hs[k] / ((f.height || 3) / (f.width || 4));
        page.items.push({ t: "photo", id: newId(), file: photoId(f.id), x: round1(M + k * (cw + 20)), y: round1(y), w: round1(w), h: round1(hs[k]) });
      });
      y += h + 20;
    }
    y += 30;
  }
  if (page.items.length || !pages.length) pages.push(page);
  return pages;
}

export async function importLegacy(who: Who, shop: string, quoteIds?: number[]) {
  const quotes = await db.quote.findMany({
    where: {
      id: quoteIds ? { in: quoteIds } : undefined,
      shop,
      ownerId: who.owners === null || who.admin ? undefined : { in: who.owners },
      notes: { some: {} },
    },
    select: { id: true, title: true, ownerId: true },
    take: 50,
  });
  if (!quotes.length) return 0;
  const done = new Set(
    (
      await db.notebook.findMany({
        where: { legacyQuoteId: { in: quotes.map((q) => q.id) } },
        select: { legacyQuoteId: true },
      })
    ).map((n) => n.legacyQuoteId),
  );
  let made = 0;
  for (const q of quotes) {
    if (done.has(q.id)) continue;
    const notes = await db.projectNote.findMany({
      where: { quoteId: q.id },
      select: {
        text: true,
        room: true,
        createdAt: true,
        files: {
          orderBy: { createdAt: "asc" },
          select: { ...fileSelect, data: true, dataPath: true },
        },
      },
    });

    const files: { sourceId: string; copy: Omit<Prisma.NotebookFileUncheckedCreateInput, "notebookId"> }[] = [];

    for (const { id, data, dataPath, ...file } of notes.flatMap((note) => note.files)) {
      const bytes = await readFile(data, dataPath);

      if (!bytes) throw Error("Fichier de note introuvable.");
      const stored = await storeFile("notebookfile", bytes, file.mime);
      files.push({ sourceId: id, copy: { ...file, data: stored.bytes, dataPath: stored.path } });
    }
    try {
      await db.$transaction(async (tx) => {
        const nb = await tx.notebook.create({
          data: { ownerId: q.ownerId, quoteId: q.id, legacyQuoteId: q.id, title: cleanTitle(`Notes · ${q.title || "projet"}`) },
          select: { id: true },
        });
        const ids = new Map<string, string>();

        for (const { sourceId, copy } of files) {
          const c = await tx.notebookFile.create({
            data: { notebookId: nb.id, ...copy },
            select: { id: true },
          });

          ids.set(sourceId, c.id);
        }
        const pages = legacyPages(notes, (old) => ids.get(old) ?? old);
        for (const [i, p] of pages.entries())
          await tx.notebookPage.create({ data: { notebookId: nb.id, position: i, content: JSON.stringify(p) } });
      });
      made++;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  return made;
}
