import { useCatalogueLinks } from "../components/catalog/QuoteDestination";
import { Link, redirect, useLoaderData, useRevalidator, type LoaderFunctionArgs } from "react-router";
import { canCreateQuotes, context } from "../services/context.server";
import { currentBasket } from "../services/sample-basket.server";
import { pageTitle } from "../domain/brand";
import { SampleBasketList, useBasketActions } from "../components/samples/SampleBasket";
import { langOfMatches, translate } from "../i18n/core";
import { useT } from "../i18n/react";

// Sélection = panier d'échantillons gardé en base (audit architecte,
// constat 11, 15/12/2026) : la même sur l'iPad et sur l'ordinateur.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Panier d’échantillons")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);

  if (!canCreateQuotes(c)) throw redirect("/app");

  if (!c.user || c.user.id <= 0)
    throw new Response("Ce compte ne demande pas d'échantillons.", { status: 403 });
  return currentBasket(c.user.id);
}

export default function Selection() {
  const keepQuote = useCatalogueLinks();
  const { t } = useT();
  const current = useLoaderData<typeof loader>();
  const { state, revalidate } = useRevalidator();
  const basket = useBasketActions({ current, loading: state !== "idle", refresh: revalidate });

  return (
    <main className="workspace selection-page">
      <header className="list-header">
        <h1>{t("Panier d’échantillons")}</h1>
        <Link to={keepQuote("/app/echantillons")} className="button">
          {t("Suivre mes demandes")}
        </Link>
      </header>
      <div className="service-note">
        {basket.items?.length ? <span>{t("Ces finitions restent dans votre panier jusqu’à l’envoi de la demande. Votre devis reste inchangé.")}</span> : null}
        <Link className="button primary" to={keepQuote("/app/catalogue")}>{t("Choisir des finitions")}</Link>
      </div>
      <section className="list-card">
        <SampleBasketList key={current.userId} basket={basket} />
      </section>
    </main>
  );
}
