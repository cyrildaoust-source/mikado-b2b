import type { LoaderFunctionArgs } from "react-router";
import { context, ownerScope } from "../services/context.server";
import { assertQuoteAccess, getQuote } from "../services/quotes.server";
import { catalogueSnapshot } from "../services/price-source.server";
import { readState } from "../domain/quote";

/**
 * Vérification du devis (Cyril, 10/12/2026) : prix du catalogue relus pour
 * les articles du devis enregistré. Lecture seule ; l'éditeur calcule les
 * écarts (app/domain/quote-check.ts) et le vendeur décide.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const c = await context(request);
  const id = Number(params.id);
  await assertQuoteAccess(c.shop, id, ownerScope(c));
  const q = await getQuote(c.shop, id);
  const state = readState(q.state);
  if (!state) return Response.json({ error: "Devis illisible." }, { status: 409 });
  try {
    return Response.json(
      {
        snapshot: await catalogueSnapshot(c.admin, state),
        demo: c.demo,
        checkedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Le catalogue ne répond pas : la vérification n’a pas pu se faire. Réessayez dans un instant." },
      { status: 503 },
    );
  }
}

