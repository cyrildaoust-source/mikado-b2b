import { useLoaderData, type LoaderFunctionArgs } from "react-router";
import { context } from "../services/context.server";
import { attachableQuotes, getNotebook, whoOf } from "../services/carnets.server";
import { displayTitle } from "../domain/carnet";
import { CarnetEditor } from "../components/carnet/CarnetEditor";
import { pageTitle } from "../domain/brand";
import carnetCss from "../styles/carnet.css?url";

/** Feuille des carnets : chargée par leurs pages seules (constat 21, 14/12/2026). */
export const links = () => [{ rel: "stylesheet", href: carnetCss }];

export const meta = ({ data }: { data?: { title?: string } }) => [{ title: pageTitle(data?.title || "Carnet") }];

/** Éditeur plein écran, à côté du menu, sans pied de page (comme le mood board). */
export const handle = { editor: true };

export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const who = whoOf(c);
  const notebook = await getNotebook(who, String(params.id));
  return {
    notebook,
    title: displayTitle(notebook.title, notebook.createdAt),
    quotes: await attachableQuotes(who, c.shop),
  };
}

export default function CarnetPage() {
  const data = useLoaderData<typeof loader>();
  return <CarnetEditor key={data.notebook.id} {...data} />;
}
