import { Link, redirect, useLoaderData, useRevalidator, type LoaderFunctionArgs } from "react-router";
import { canCreateQuotes, context } from "../services/context.server";
import { basketVersion, listBasket } from "../services/sample-basket.server";
import { pageTitle } from "../domain/brand";
import { SampleBasketList, useBasketActions } from "../components/samples/SampleBasket";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";

// Sélection = panier d'échantillons gardé en base (audit architecte,
// constat 11, 15/12/2026) : la même sur l'iPad et sur l'ordinateur.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Sélection")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);

  if (!canCreateQuotes(c)) throw redirect("/app");

  if (!c.user || c.user.id <= 0)
    throw new Response("Ce compte ne demande pas d'échantillons.", { status: 403 });
  const items = await listBasket(c.user.id);

  return { items, version: basketVersion(items) };
}

export default function Selection() {
  const { t } = useT();
  const current = useLoaderData<typeof loader>();
  const { state, revalidate } = useRevalidator();
  const basket = useBasketActions({ current, loading: state !== "idle", refresh: revalidate });

  return (
    <main className="workspace selection-page">
      <header className="list-header">
        <h1>{t("Ma sélection")}</h1>
        <Link to="/app/echantillons" className="button">
          {t("Suivre mes demandes")}
        </Link>
      </header>
      <section className="list-card">
        <SampleBasketList basket={basket} />
      </section>
    </main>
  );
}
