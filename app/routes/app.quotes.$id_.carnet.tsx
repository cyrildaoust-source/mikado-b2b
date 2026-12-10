import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess, getQuote } from "../services/quotes.server";
import { quoteSections, reference } from "../domain/quote";
import { quoteState } from "../services/moodboard.server";
import { listNotes } from "../services/notebook.server";
import { Notebook } from "../components/notebook/Notebook";
import { pageTitle } from "../domain/brand";

export const meta = ({ data }: { data?: { number?: string } }) => [
  { title: pageTitle(`Carnet ${data?.number || ""}`) },
];

/**
 * Carnet du projet (Cyril, 10/12/2026) : notes, photos prises sur place et
 * documents. À part du devis : rien n'entre dans le devis, son PDF ni la page
 * du client.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const q = await getQuote(c.shop, id);
  if (q.status === "deleted")
    throw new Response("Ce devis est à la corbeille.", { status: 404 });
  const state = await quoteState(q.state);
  return {
    id,
    number: q.number || reference(id, q.createdAt),
    project: state.project,
    rooms: [...new Set(quoteSections(state, { empty: true }).map((s) => s.title))],
    notes: await listNotes(id),
    me: c.user?.id || null,
    now: new Date().toISOString(),
  };
}

export default function NotebookPage() {
  const data = useLoaderData<typeof loader>();
  return <Notebook key={data.id} {...data} />;
}
