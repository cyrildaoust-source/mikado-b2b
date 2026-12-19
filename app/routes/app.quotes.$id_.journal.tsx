import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { ProjectJournal } from "../components/moodboard/ProjectJournal";
import { pageTitle } from "../domain/brand";
import { namedBoards } from "../domain/project-journal";
import { reference } from "../domain/quote";
import { context } from "../services/context.server";
import {
  boardSections, getMood, getMoodQuote, projectInspirationPhotos, quoteState,
} from "../services/moodboard.server";
import { projectJournal, moodRevision } from "../services/project-journal.server";

export const meta = ({ data }: { data?: { number?: string } }) => [
  { title: pageTitle(`Journal du projet ${data?.number || ""}`) },
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  const q = await getMoodQuote(c, id);
  const state = await quoteState(q.state);
  // Consultation en amont : ni composition automatique du moodboard ni écriture du devis.
  const [mood, { journal, plans }, photos] = await Promise.all([
    getMood(id), projectJournal(id), projectInspirationPhotos(c, id),
  ]);
  const sections = await boardSections(state, null, photos);
  return {
    id,
    number: q.number || reference(id, q.createdAt),
    project: state.project,
    archived: q.status === "archived" || q.status === "deleted",
    quoteRevision: moodRevision(q.state),
    revision: mood.revision,
    pages: namedBoards(mood.boards, sections).map(({ title }) => title),
    journal,
    plans,
  };
}

export default function ProjectJournalPage() {
  const data = useLoaderData<typeof loader>();
  return <ProjectJournal key={data.id} {...data} />;
}
