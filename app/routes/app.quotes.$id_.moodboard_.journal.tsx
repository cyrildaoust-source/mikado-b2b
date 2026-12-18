import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { context } from "../services/context.server";
import { errorFields } from "../domain/fields";
import { JOURNAL_CHANGES, JOURNAL_TITLE, namedBoards } from "../domain/project-journal";
import {
  boardSections, getMood, getMoodQuote, journalImages, projectInspirationPhotos, quoteState,
} from "../services/moodboard.server";
import {
  findJournalRequest, getJournalImage, listJournal, moodRevision, saveJournalEntry,
} from "../services/project-journal.server";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const line = (max: number) => z.string().max(max).transform((s) => s.replace(/\s+/gu, " ").trim())
  .refine((s) => !/\p{Cc}/u.test(s));
const inputSchema = z.object({
  requestId: z.string().uuid(),
  revision: hash,
  quoteRevision: hash,
  title: line(JOURNAL_TITLE).refine(Boolean),
  changes: line(JOURNAL_CHANGES),
  count: z.coerce.number().int().positive(),
});

export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  const q = await getMoodQuote(c, id);
  if (Number(request.headers.get("content-length")) > 16_384)
    return Response.json({ error: "Envoi trop volumineux." }, { status: 413 });
  const result = inputSchema.safeParse(Object.fromEntries(await request.formData()));
  if (!result.success)
    return Response.json({ error: "Vérifiez le nom et les modifications de l’étape." }, { status: 400 });

  const input = result.data;
  const previous = await findJournalRequest(id, input.requestId);
  if (previous) return Response.json({ journal: await listJournal(id) });

  const conflict = () => Response.json({ error: "Le devis a changé. Rechargez la page." }, { status: 409 });
  if (q.status === "archived" || q.status === "deleted" || input.quoteRevision !== moodRevision(q.state))
    return conflict();
  const mood = await getMood(id);
  if (mood.revision !== input.revision) return conflict();
  const state = await quoteState(q.state);
  const sections = await boardSections(state, null, await projectInspirationPhotos(c, id));
  const pages = namedBoards(mood.boards, sections);
  if (!pages.length || input.count !== pages.length) return conflict();

  // Le serveur dessine les planches enregistrées. Un envoi incomplet ne crée aucune étape.
  let images: Buffer[];
  try {
    images = await journalImages(id, pages.map((p) => p.board));
  } catch (e) {
    console.error("[journal.render]", errorFields(e).name);
    return Response.json({
      error: "Impossible de copier toutes les planches. Vérifiez les images, puis réessayez.",
    }, { status: 422 });
  }
  try {
    await saveJournalEntry(id, { ...input, quoteState: q.state, ownerId: q.ownerId },
      pages.map(({ title }, i) => ({ title, data: images[i] })));
    return Response.json({ journal: await listJournal(id) }, { status: 201 });
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("[journal.save]", errorFields(e).name);
    return Response.json({ error: "Enregistrement impossible." }, { status: 500 });
  }
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await getMoodQuote(c, id);
  const query = new URL(request.url).searchParams;
  const entry = query.get("entry") ?? "";
  const page = query.get("page") ?? "";
  if (!/^[a-z0-9]{1,40}$/.test(entry) || !/^\d{1,3}$/.test(page))
    throw new Response("Planche introuvable", { status: 404 });
  const bytes = await getJournalImage(id, entry, Number(page));
  if (!bytes) throw new Response("Planche introuvable", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
