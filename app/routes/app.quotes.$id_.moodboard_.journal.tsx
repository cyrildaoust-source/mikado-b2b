import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { z } from "zod";
import { context, type Context } from "../services/context.server";
import { errorFields } from "../domain/fields";
import { JOURNAL_CHANGES, JOURNAL_TITLE, namedBoards } from "../domain/project-journal";
import {
  boardSections, getMood, getMoodQuote, journalImages, projectInspirationPhotos, quoteState,
} from "../services/moodboard.server";
import {
  cancelJournalPlan, checkJournalTitle, findJournalRequest, getJournalImage, moodRevision,
  planJournalStep, projectJournal, saveJournalEntry,
} from "../services/project-journal.server";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const conflict = () => Response.json({ error: "Le devis a changé. Rechargez la page." }, { status: 409 });
const line = (max: number) => z.string().max(max).transform((s) => s.replace(/\s+/gu, " ").trim())
  .refine((s) => !/\p{Cc}/u.test(s));
const requestId = z.string().uuid();
const planId = z.string().regex(/^[a-z0-9]{1,40}$/);
const title = line(JOURNAL_TITLE).refine(Boolean);
const inputSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("plan"), requestId, title }),
  z.object({ intent: z.literal("cancel-plan"), planId }),
  z.object({
    intent: z.literal("save"),
    requestId,
    planId: planId.optional(),
    revision: hash,
    quoteRevision: hash,
    title,
    changes: line(JOURNAL_CHANGES),
    count: z.coerce.number().int().positive(),
  }),
]);

export async function action({ request, params }: ActionFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  const q = await getMoodQuote(c, id);
  if (Number(request.headers.get("content-length")) > 16_384)
    return Response.json({ error: "Envoi trop volumineux." }, { status: 413 });
  const result = inputSchema.safeParse({ intent: "save", ...Object.fromEntries(await request.formData()) });
  if (!result.success)
    return Response.json({ error: "Vérifiez le nom et les modifications de l’étape." }, { status: 400 });

  const input = result.data;
  if (q.status === "archived" || q.status === "deleted") return conflict();
  const success = async (status = 200) => Response.json(await projectJournal(id), { status });
  try {
    if (input.intent === "plan") {
      const created = await planJournalStep(id, { ...input, ownerId: q.ownerId });
      return await success(created ? 201 : 200);
    }
    if (input.intent === "cancel-plan") {
      await cancelJournalPlan(id, input.planId, q.ownerId);
      return await success();
    }
    if (await findJournalRequest(id, input.requestId)) return await success();
    if (input.quoteRevision !== moodRevision(q.state)) return conflict();
    await checkJournalTitle(id, input);
    await capture(id, q, input, c);
    return await success(201);
  } catch (e) {
    if (e instanceof Response) {
      // Une première requête a pu se terminer depuis le contrôle du nom.
      if (e.status === 409 && input.intent === "save" && await findJournalRequest(id, input.requestId))
        return success();
      return e;
    }
    console.error("[journal.save]", errorFields(e).name);
    return Response.json({ error: "Enregistrement impossible." }, { status: 500 });
  }
}

async function capture(
  id: number,
  q: Awaited<ReturnType<typeof getMoodQuote>>,
  input: Extract<z.infer<typeof inputSchema>, { intent: "save" }>,
  c: Context,
) {
  const mood = await getMood(id);
  if (mood.revision !== input.revision) throw conflict();
  const state = await quoteState(q.state);
  const sections = await boardSections(state, null, await projectInspirationPhotos(c, id));
  const pages = namedBoards(mood.boards, sections);
  if (!pages.length || input.count !== pages.length) throw conflict();

  // Le serveur dessine les planches enregistrées. Un envoi incomplet ne crée aucune étape.
  let images: Buffer[];
  try {
    images = await journalImages(id, pages.map((p) => p.board));
  } catch (e) {
    console.error("[journal.render]", errorFields(e).name);
    throw Response.json({
      error: "Impossible de copier toutes les planches. Vérifiez les images, puis réessayez.",
    }, { status: 422 });
  }
  await saveJournalEntry(id, { ...input, quoteState: q.state, ownerId: q.ownerId },
    pages.map(({ title }, i) => ({ title, data: images[i] })));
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
