import type { LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { reference } from "../domain/quote";
import { isKeyOf } from "../domain/one-of";
import { errorFields } from "../domain/fields";
import { fileName } from "../domain/moodboard";
import { namedBoards } from "../domain/project-journal";
import { listJournal } from "../services/project-journal.server";
import { journalForExport } from "../services/project-journal-export.server";
import {
  boardSections,
  getMood,
  getMoodQuote,
  moodDocx,
  moodPdf,
  moodPng,
  moodPptx,
  projectInspirationPhotos,
  quoteState,
} from "../services/moodboard.server";

const TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  const q = await getMoodQuote(c, id);
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  if (!isKeyOf(TYPES, format)) throw new Response("Format inconnu", { status: 400 });
  const state = await quoteState(q.state);
  const [sections, mood] = await Promise.all([
    projectInspirationPhotos(c, id).then((photos) => boardSections(state, null, photos)),
    getMood(id),
  ]);
  const boards = namedBoards(mood.boards, sections);
  const key = url.searchParams.get("board");
  const chosen = key ? boards.filter((b) => b.board.key === key) : boards;
  if (!chosen.length) throw new Response("Planche vide", { status: 404 });
  const number = q.number || reference(id, q.createdAt);
  const name = fileName(
    number,
    "mood board",
    key && chosen.length === 1 ? chosen[0].title : state.project,
  );
  const render = async () => {
    if (format === "png") return moodPng(id, chosen[0].board);
    const journal = await journalForExport(url.searchParams, () => listJournal(id), state.language);
    if (format === "pdf") return moodPdf(id, chosen.map((b) => b.board), journal);
    return format === "docx"
      ? moodDocx(id, chosen, state.project, journal)
      : moodPptx(id, chosen, state.project, journal);
  };
  let bytes: Awaited<ReturnType<typeof render>>;
  try {
    bytes = await render();
  } catch (e) {
    if (e instanceof Response) return e;
    // Le texte d'une panne du rendu (Chromium, PowerPoint) est anglais :
    // l'écran reçoit une clé fixe, jamais la page d'erreur du serveur.
    console.error("[moodboard.export]", errorFields(e).name || "valeur levée hors Error");
    return Response.json({ error: "Export impossible." }, { status: 500 });
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": TYPES[format],
      "Content-Disposition": `attachment; filename="${name}.${format}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
