import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { reference } from "../domain/quote";
import {
  boardSections,
  projectInspirationPhotos,
  getMood,
  getMoodQuote,
  listUploads,
  quoteState,
} from "../services/moodboard.server";
import { libraryShelf } from "../services/library.server";
import { listJournal, moodRevision } from "../services/project-journal.server";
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

  const q = await getMoodQuote(c, id);
  const state = await quoteState(q.state);

  const [sections, saved, uploads, shelf, journal] = await Promise.all([
    projectInspirationPhotos(c, id).then((photos) => boardSections(state, c.admin, photos)),
    getMood(id),
    listUploads(id),
    libraryShelf(),
    listJournal(id),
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
    journal,
    quoteRevision: moodRevision(q.state),
    archived: q.status === "archived" || q.status === "deleted",
    mood,
    createdFirstRoom: !!initial,
    revision: saved.revision,
    uploads,
    library,
    libraryTotals: shelf.totals,
  };
}

export default function MoodBoardPage() {
  const data = useLoaderData<typeof loader>();
  return <MoodBoardEditor key={data.id} {...data} />;
}
