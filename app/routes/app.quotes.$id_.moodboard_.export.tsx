import type { LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess, getQuote } from "../services/quotes.server";
import { reference } from "../domain/quote";
import { isKeyOf } from "../domain/one-of";
import { errorFields } from "../domain/fields";
import { fileName, projectPages, roomOf } from "../domain/moodboard";
import {
  boardSections,
  getMood,
  moodDocx,
  moodPdf,
  moodPng,
  moodPptx,
  quoteState,
} from "../services/moodboard.server";

const TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
} as const;

/** Export du mood board enregistré : PowerPoint, PDF ou image HD d'une planche. */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  if (!isKeyOf(TYPES, format)) throw new Response("Format inconnu", { status: 400 });
  const q = await getQuote(c.shop, id);
  const state = await quoteState(q.state);
  // Ordre des pièces du devis ; les titres viennent des pièces.
  const sections = await boardSections(state, null).catch(() => []);
  const mood = await getMood(id);
  // Pages des pièces dans l'ordre du devis, puis des pages de chaque pièce.
  const pages = (
    sections.length ? projectPages(mood.boards, sections.map((s) => s.key)) : mood.boards
  ).filter((b) => b.items.length);
  const boards = pages.map((board) => {
    const room = roomOf(board);
    const same = pages.filter((b) => roomOf(b) === room);
    const title = sections.find((s) => s.key === room)?.title || "";
    return { board, title: same.length > 1 ? `${title} ${same.indexOf(board) + 1}` : title };
  });
  const key = url.searchParams.get("board");
  const chosen = key ? boards.filter((b) => b.board.key === key) : boards;
  if (!chosen.length) throw new Response("Planche vide", { status: 404 });
  const number = q.number || reference(id, q.createdAt);
  const name = fileName(
    number,
    "mood board",
    key && chosen.length === 1 ? chosen[0].title : state.project,
  );
  const render = () =>
    format === "pdf"
      ? moodPdf(id, chosen.map((b) => b.board))
      : format === "png"
        ? moodPng(id, chosen[0].board)
        : format === "docx"
          ? moodDocx(id, chosen, state.project)
          : moodPptx(id, chosen, state.project);
  let bytes: Awaited<ReturnType<typeof render>>;
  try {
    bytes = await render();
  } catch (e) {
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
