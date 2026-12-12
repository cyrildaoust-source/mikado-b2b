import { useEffect } from "react";
import { useNonce } from "./lib/nonce";
import { skipRevalidateWhenOffline } from "./lib/offline";
import type { LoaderFunctionArgs } from "react-router";
import appCss from "./styles/app.css?url";
import documentCss from "./styles/document.css?url";
import refonteCss from "./styles/refonte.css?url";
import proCss from "./styles/pro.css?url";
import outilCss from "./styles/outil.css?url";
import dashboardCss from "./styles/dashboard.css?url";
import classesCss from "./styles/classes.css?url";
import systemeCss from "./styles/systeme.css?url";
import parrainageCss from "./styles/parrainage.css?url";
import finitionCatalogueCss from "./styles/finition-catalogue.css?url";
import finitionDevisCss from "./styles/finition-devis.css?url";
import finitionMoodboardCss from "./styles/finition-moodboard.css?url";
import finitionPagesCss from "./styles/finition-pages.css?url";
import studioCss from "./styles/studio.css?url";
import activiteCss from "./styles/activite.css?url";
import marquesCss from "./styles/marques.css?url";
import charteCss from "./styles/charte.css?url";
import adresseCss from "./styles/adresse.css?url";
import delaisCss from "./styles/delais.css?url";
import ecransCss from "./styles/ecrans.css?url";
import moodboardEditeurCss from "./styles/moodboard-editeur.css?url";
import carnetCss from "./styles/carnet.css?url";
import verificationCss from "./styles/verification.css?url";
import presentationsEcranCss from "./styles/presentations-ecran.css?url";
import finitionUiCss from "./styles/finition-ui.css?url";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteError,
  useRouteLoaderData,
} from "react-router";
import { isDemo } from "./services/context.server";
import { isStandalone } from "./services/mode.server";
import { pageTitle, APP_NAME } from "./domain/brand";
import { installSteadyButtons } from "./lib/steady-buttons";

/** Constat 59 : pas de relecture après un envoi coupé par le réseau. */
export const shouldRevalidate = skipRevalidateWhenOffline;

export const meta = () => [
  { title: pageTitle() },
  // Outil privé : aucune page n'a à apparaître dans un moteur de recherche.
  { name: "robots", content: "noindex, nofollow" },
];

// Une feuille de style par usage. L'outil pro (autonome ou démo) n'a que la
// sienne, outil.css ; l'app intégrée à l'admin Shopify garde les anciennes.
// document.css habille le devis (aperçu), le PDF l'embarque à part.
const STYLES = {
  pro: [
    documentCss,
    outilCss,
    finitionPagesCss,
    finitionCatalogueCss,
    finitionDevisCss,
    finitionMoodboardCss,
    dashboardCss,
    classesCss,
    parrainageCss,
    // Base visuelle commune, chargée en dernier : elle a le dernier mot.
    systemeCss,
    // Direction « studio » (01/12/2026) : elle habille par-dessus tout le reste.
    studioCss,
    // Page « Activité » : suivi d'usage des architectes.
    activiteCss,
    // Page « Marques » : catalogues, mediabox, 3D et délais par marque.
    marquesCss,
    // Charte graphique (03/12/2026) : jetons et composants uniques, en dernier.
    charteCss,
    // Adresse en champs (04/12/2026).
    adresseCss,
    // Délai de la marque sous le prix (05/12/2026).
    delaisCss,
    // Revue écran par écran (06/12/2026) : défauts de mise en page, en dernier.
    ecransCss,
    // Éditeur de mood board plein écran (09/12/2026).
    moodboardEditeurCss,
    // Carnet du projet : notes, photos et documents (10/12/2026).
    carnetCss,
    // Vérification du devis : ce qui a changé au catalogue (10/12/2026).
    verificationCss,
    presentationsEcranCss,
    // Audit UI du 12/12/2026 : formes uniques (états vides, cartes, libellés).
    finitionUiCss,
  ],
  admin: [appCss, documentCss, refonteCss, proCss, adresseCss, verificationCss],
};

export async function loader(_: LoaderFunctionArgs) {
  return { pro: isDemo() || isStandalone() };
}

// Vercel : une seule fonction pour toute l'app, assez longue et large pour le PDF
// (Chromium). Une config par route coupait l'app en deux fonctions.
export const config = { maxDuration: 60, memory: 2048 };

export default function App() {
  const pro = useRouteLoaderData<typeof loader>("root")?.pro ?? false;
  const nonce = useNonce();
  useEffect(() => {
    if (document.getElementById("polaris-script")) return;
    // Outil pro : pas de composants Polaris, outil.css habille s-section et
    // s-badge. Polaris reste chargé dans l'admin Shopify.
    if (pro) return;
    const script = document.createElement("script");
    script.id = "polaris-script";
    script.src = "https://cdn.shopify.com/shopifycloud/polaris.js";
    document.head.appendChild(script);
  }, [pro]);
  useEffect(() => (pro ? installSteadyButtons() : undefined), [pro]);
  return (
    <html lang="fr">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        {!pro && (
          <>
            <link rel="preconnect" href="https://cdn.shopify.com/" />
            <link
              rel="stylesheet"
              href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
            />
          </>
        )}
        <Meta />
        {(pro ? STYLES.pro : STYLES.admin).map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
        <Links />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration nonce={nonce} />
        <Scripts nonce={nonce} />
      </body>
    </html>
  );
}

/**
 * Erreur hors de /app (adresse inconnue, lien mal copié) : une page sobre en
 * français, aux couleurs de l'outil. Sans elle, le visiteur voyait la page
 * anglaise de React Router (« Unhandled Thrown Response! », audit 27/11).
 */
export function ErrorBoundary() {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const missing = status === 404 || status === 410;
  return (
    <html lang="fr">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{missing ? "Page introuvable" : "Erreur"} · Mikado Pro</title>
        {STYLES.pro.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
      </head>
      <body>
        <main className="workspace error-page">
          <div className="error-card">
            <p className="error-code">
              {missing ? `Erreur ${status}` : "Erreur"}
            </p>
            <h1>{missing ? "Page introuvable" : "Une erreur est survenue"}</h1>
            <p>
              {missing
                ? "Cette adresse ne mène à aucune page. Le lien est peut-être incomplet."
                : "Rechargez la page. Si le problème persiste, prévenez Mikado Pro."}
            </p>
            <div className="error-actions">
              <a className="button primary" href="/app">
                Ouvrir {APP_NAME}
              </a>
            </div>
          </div>
        </main>
        <Scripts />
      </body>
    </html>
  );
}
