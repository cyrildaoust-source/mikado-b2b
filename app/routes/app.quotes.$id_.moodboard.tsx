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
import moodboardCss from "../styles/moodboard-editeur.css?url";

export const meta = ({ data }: { data?: { number?: string } }) => [
  { title: pageTitle(`Mood board ${data?.number || ""}`) },
];

/**
 * Éditeur : la page prend toute la place à côté du menu de l'outil, sans
 * pied de page. Le menu reste, comme partout dans l'outil (Cyril, 09/12/2026).
 */
export const handle = { editor: true };

/**
 * Feuille de l'éditeur (19 ko) : chargée ici seulement, pour que les autres
 * pages s'affichent plus tôt (constat 21, audit du 14/12/2026). Elle n'habille
 * que des classes mbe-*, propres à l'éditeur.
 */
export const links = () => [{ rel: "stylesheet", href: moodboardCss }];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  // Droit d'accès et devis : lus ensemble, le refus l'emporte.
  const [, q] = await Promise.all([
    assertQuoteAccess(c.shop, id, ownerScope(c)),
    getQuote(c.shop, id),
  ]);
  if (q.status === "deleted")
    throw new Response("Ce devis est à la corbeille.", { status: 404 });
  const state = await quoteState(q.state);
  const [sections, saved, uploads, shelf] = await Promise.all([
    boardSections(state, c.admin),
    getMood(id),
    listUploads(id),
    libraryShelf(),
  ]);
  // Une matière retirée de la bibliothèque disparaît des planches.
  const mood = {
    boards: saved.boards.map((b) => ({
      ...b,
      items: b.items.filter(
        (i) =>
          !(
            i.kind === "material" &&
            i.src.startsWith("library:") &&
            !shelf.byId.has(i.src.slice(8))
          ),
      ),
    })),
  };
  // La page reçoit le début de chaque éditeur (ce que l'étagère montre sans
  // recherche) et les matières déjà posées ; le reste de la bibliothèque est
  // lu par /app/matieres/liste quand on cherche.
  const shown = new Set(shelf.head.map((m) => m.id));
  const placed = [
    ...new Set(
      mood.boards.flatMap((b) =>
        b.items.flatMap((i) =>
          i.kind === "material" && i.src.startsWith("library:") ? [i.src.slice(8)] : [],
        ),
      ),
    ),
  ].flatMap((key) => {
    const m = shelf.byId.get(key);
    return m && !shown.has(key) ? [m] : [];
  });
  const library = [...shelf.head, ...placed];
  return {
    id,
    number: q.number || reference(id, q.createdAt),
    project: state.project,
    client: state.client,
    sections,
    mood,
    uploads,
    library,
    libraryTotals: shelf.totals,
  };
}

export default function MoodBoardPage() {
  const data = useLoaderData<typeof loader>();
  return <MoodBoardEditor key={data.id} {...data} />;
}
