import type { LoaderFunctionArgs } from "react-router";
import { parseCatalogQuery } from "../domain/catalog-query";
import { context } from "../services/context.server";
import { shelfDesigners } from "../services/catalog-index.server";

// Le catalogue sans filtre s'ouvre sans attendre l'index. La liste des
// designers n'est nécessaire qu'à l'ouverture des filtres.
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  const filters = parseCatalogQuery(new URL(request.url).searchParams);
  const designers = await shelfDesigners(c.admin, c.shop, filters).catch(() => null);

  return { designers, filters };
}
