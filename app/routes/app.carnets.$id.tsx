import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { attachableQuotes, getNotebook, whoOf } from "../services/carnets.server";
import { displayTitle } from "../domain/carnet";
import { CarnetEditor } from "../components/carnet/CarnetEditor";
import { pageTitle } from "../domain/brand";

export const meta = ({ data }: { data?: { title?: string } }) => [{ title: pageTitle(data?.title || "Carnet") }];

export const handle = { editor: true };

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const who = whoOf(c);

  const [notebook, quotes] = await Promise.all([
    getNotebook(who, String(params.id)),
    attachableQuotes(who, c.shop),
  ]);

  return {
    notebook,
    title: displayTitle(notebook.title, notebook.createdAt),
    quotes,
  };
}

export default function CarnetPage() {
  const data = useLoaderData<typeof loader>();

  return <CarnetEditor key={data.notebook.id} {...data} />;
}
