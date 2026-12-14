import { useEffect } from "react";
import { useNonce } from "./lib/nonce";
import { skipRevalidateWhenOffline } from "./lib/offline";
import type { LoaderFunctionArgs } from "react-router";
import appCss from "./styles/app.css?url";
import ensembleCss from "./styles/ensemble.css?url";
import inter400 from "@fontsource/inter/files/inter-latin-400-normal.woff2?url";
import inter500 from "@fontsource/inter/files/inter-latin-500-normal.woff2?url";
import documentCss from "./styles/document.css?url";
import refonteCss from "./styles/refonte.css?url";
import proCss from "./styles/pro.css?url";
import adresseCss from "./styles/adresse.css?url";
import mobileNatifCss from "./styles/mobile-natif.css?url";
import verificationCss from "./styles/verification.css?url";
import formulairesCss from "./styles/formulaires.css?url";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteError,
  useMatches,
  useRouteLoaderData,
} from "react-router";
import { isLang, translate, type Lang } from "./i18n/core";
import { requestLang } from "./i18n/lang.server";
import { LangProvider } from "./i18n/react";
import { isDemo } from "./services/context.server";
import { isStandalone } from "./services/mode.server";
import { pageTitle, APP_NAME } from "./domain/brand";
import { installSteadyButtons } from "./lib/steady-buttons";
import { MesureVitesse } from "./components/MesureVitesse";

/** Constat 59 : pas de relecture après un envoi coupé par le réseau. */
export const shouldRevalidate = skipRevalidateWhenOffline;

export const meta = () => [
  { title: pageTitle() },
  // Outil privé : aucune page n'a à apparaître dans un moteur de recherche.
  { name: "robots", content: "noindex, nofollow" },
];

// L'outil pro (autonome ou démo) charge un seul fichier, ensemble.css, qui
// réunit ses feuilles dans l'ordre ; l'app intégrée à l'admin Shopify garde
// les anciennes.
// document.css habille le devis (aperçu), le PDF l'embarque à part.
const STYLES = {
  pro: [ensembleCss],
  admin: [appCss, documentCss, refonteCss, proCss, adresseCss, verificationCss, formulairesCss, mobileNatifCss],
};

/**
 * Écran du téléphone (skill mobile-native) : la page va sous l'encoche et la
 * barre d'accueil (viewport-fit=cover, mobile-natif.css s'en écarte par
 * env(safe-area-inset-*)) ; sur Android, le clavier réduit la page au lieu de
 * la recouvrir. Le zoom reste permis : les champs font 16 px sur écran tactile.
 * Une seule couleur de barre d'état : l'outil n'a pas de thème sombre, son
 * bandeau du haut est blanc dans les deux réglages du système.
 */
const VIEWPORT = "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content";

export async function loader({ request }: LoaderFunctionArgs) {
  return {
    pro: isDemo() || isStandalone(),
    lang: await requestLang(request),
    // Mesure de vitesse réelle : sur Vercel seulement (script servi par Vercel).
    insights: process.env.VERCEL === "1",
  };
}

/**
 * Langue de la page : celle d'une page qui impose la sienne (la proposition
 * d'un client, dans la langue choisie par le bureau), sinon celle du visiteur.
 */
function usePageLang(): Lang {
  const root = useRouteLoaderData<typeof loader>("root");
  const matches = useMatches();
  for (let i = matches.length - 1; i >= 0; i--) {
    const d = matches[i].data as { docLang?: unknown } | undefined;
    if (d && isLang(d.docLang)) return d.docLang;
  }
  return root?.lang ?? "fr";
}

// Vercel : une seule fonction pour toute l'app, assez longue et large pour le PDF
// (Chromium). Une config par route coupait l'app en deux fonctions.
export const config = { maxDuration: 60, memory: 2048 };

export default function App() {
  const root = useRouteLoaderData<typeof loader>("root");
  const pro = root?.pro ?? false;
  const nonce = useNonce();
  const lang = usePageLang();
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
    <html lang={lang}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content={VIEWPORT} />
        <meta name="theme-color" content="#ffffff" />
        <meta name="color-scheme" content="light" />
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
        {/* Les deux graisses du texte courant partent avec la feuille de style,
            sans attendre qu'elle soit lue : le texte s'affiche d'emblée dans
            sa police. */}
        {pro &&
          [inter400, inter500].map((href) => (
            <link key={href} rel="preload" as="font" type="font/woff2" href={href} crossOrigin="anonymous" />
          ))}
        <Links />
      </head>
      <body>
        <LangProvider lang={lang}>
          <Outlet />
        </LangProvider>
        {root?.insights && <MesureVitesse />}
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
  const lang = useRouteLoaderData<typeof loader>("root")?.lang ?? "fr";
  const t = (src: string, vars?: Record<string, string | number>) => translate(lang, src, vars);
  return (
    <html lang={lang}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content={VIEWPORT} />
        <meta name="theme-color" content="#ffffff" />
        <meta name="color-scheme" content="light" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{missing ? t("Page introuvable") : t("Erreur")} · Mikado Pro</title>
        {STYLES.pro.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
      </head>
      <body>
        <main className="workspace error-page">
          <div className="error-card">
            <p className="error-code">
              {missing ? t("Erreur {status}", { status }) : t("Erreur")}
            </p>
            <h1>{missing ? t("Page introuvable") : t("Une erreur est survenue")}</h1>
            <p>
              {missing
                ? t("Le lien est peut-être incomplet.")
                : t("Rechargez la page, ou prévenez Mikado Pro.")}
            </p>
            <div className="error-actions">
              <a className="button primary" href="/app">
                {t("Ouvrir {app}", { app: APP_NAME })}
              </a>
            </div>
          </div>
        </main>
        <Scripts />
      </body>
    </html>
  );
}
