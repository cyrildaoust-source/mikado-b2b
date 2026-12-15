import { Link, redirect, type LoaderFunctionArgs } from "react-router";
import { canCreateQuotes, context } from "../services/context.server";
import { pageTitle } from "../domain/brand";
import { SampleBasketList, useSampleBasket } from "../components/samples/SampleBasket";
import { PriceViewMenu } from "../components/PriceViewMenu";
import { CataloguePrice } from "../components/ProPrice";
import { sized } from "../components/catalog/image";
import {
  clearSelection,
  readSelection,
  type Picked,
} from "../lib/selection";
import { langOfMatches, screenDay, translate } from "../i18n/core";
import { useT } from "../i18n/react";

// Sélection = panier d'échantillons gardé en base (audit architecte,
// constat 11, 15/12/2026) : la même sur l'iPad et sur l'ordinateur.

export const meta = ({ matches }: { matches: { id?: string; data?: unknown }[] }) => [
  { title: pageTitle(translate(langOfMatches(matches), "Sélection")) },
];

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  if (!canCreateQuotes(c)) throw redirect("/app");
  return null;
}

export default function Selection() {
  const { t } = useT();
  const basket = useSampleBasket();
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
