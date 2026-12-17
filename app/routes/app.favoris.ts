import type { LoaderFunctionArgs } from "react-router";
import { context, requireCanCreateQuotes } from "../services/context.server";
import { brandRules, isVisible } from "../services/catalog.server";
import { cardsFor } from "../services/catalog-index.server";
import { loadUsualLeadTimes, withUsualLead } from "../services/lead-times.server";

// Le navigateur ne conserve que des identifiants. Vérifier à chaque ouverture
// les droits et la visibilité, et reprendre les prix et les délais du catalogue.
export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  // Les deux espaces peuvent consulter le catalogue et comparer ses références.
  if (c.user?.role !== "admin") requireCanCreateQuotes(c);
  const values = new URL(request.url).searchParams.getAll("id");
  if (values.length > 60 || values.some((id) => !/^\d{1,20}$/.test(id)))
    throw new Response("Sélection invalide", { status: 400 });
  const ids = [...new Set(values)].map((id) => `gid://shopify/Product/${id}`);
  try {
    const [cards, rules, usual] = await Promise.all([
      cardsFor(c.admin, ids, false), brandRules(), loadUsualLeadTimes(),
    ]);
    const visible = ids.flatMap((id) => {
      const item = cards.get(id);
      return item && isVisible(item, rules) ? [item] : [];
    });
    return { items: withUsualLead(visible, usual), error: false };
  } catch {
    return { items: [], error: true };
  }
}
