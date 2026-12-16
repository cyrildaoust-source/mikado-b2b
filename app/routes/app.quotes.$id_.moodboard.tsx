import { TooltipProvider } from "../components/ui/tooltip";
import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess, getQuote } from "../services/quotes.server";
import { reference } from "../domain/quote";
import {
  boardSections,
  getMood,
  listUploads,
  quoteState,
} from "../services/moodboard.server";
import { libraryShelf } from "../services/library.server";
import { MoodBoardEditor } from "../components/moodboard/MoodBoardEditor";
import { pageTitle } from "../domain/brand";
import { firstRoomBoard, libraryId } from "../domain/moodboard";

export const meta = ({ data }: { data?: { number?: string } }) => [
  { title: pageTitle(`Mood board ${data?.number || ""}`) },
];

export const handle = { editor: true };

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  const [, q] = await Promise.all([
    assertQuoteAccess(c.shop, id, ownerScope(c)),
    getQuote(c.shop, id),
  ]);
  const state = await quoteState(q.state);
  const [sections, saved, uploads, shelf] = await Promise.all([
    boardSections(state, c.admin),
    getMood(id),
    listUploads(id),
    libraryShelf(),
  ]);
  const mood = {
    boards: saved.boards.map((b) => ({
      ...b,
      itemsBackToFront: b.itemsBackToFront.filter(
        (i) =>
          !(
            i.kind === "material" &&
            libraryId(i.src) !== null &&
            !shelf.byId.has(libraryId(i.src)!)
          ),
      ),
    })),
  };
  const shown = new Set(shelf.head.map((m) => m.id));
  const placed = [
    ...new Set(
      mood.boards.flatMap((b) =>
        b.itemsBackToFront.flatMap((i) =>
          i.kind === "material" && libraryId(i.src) !== null ? [libraryId(i.src)!] : [],
        ),
      ),
    ),
  ].flatMap((key) => {
    const m = shelf.byId.get(key);
    return m && !shown.has(key) ? [m] : [];
  });
  const library = [...shelf.head, ...placed];
  const initial = firstRoomBoard(sections, mood.boards, state.project);
  if (initial) mood.boards.push(initial);
  return {
    id,
    number: q.number || reference(id, q.createdAt),
    project: state.project,
    client: state.client,
    sections,
    mood,
    createdFirstRoom: !!initial,
    uploads,
    library,
    libraryTotals: shelf.totals,
  };
}

export default function MoodBoardPage() {
  const data = useLoaderData<typeof loader>();
  return (
    <TooltipProvider delayDuration={400}>
      <MoodBoardEditor key={data.id} {...data} />
    </TooltipProvider>
  );
}
