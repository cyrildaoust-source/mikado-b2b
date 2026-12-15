import { ToastProvider } from "./components/ui/Toast";
import { useEffect, useState } from "react";
import { useNonce } from "./lib/nonce";
import { skipRevalidateWhenOffline } from "./lib/offline";
import type { LoaderFunctionArgs } from "react-router";
import ensembleCss from "./styles/ensemble.css?url";
import clientCss from "./styles/ensemble-client.css?url";
import entreeCss from "./styles/ensemble-entree.css?url";
import critiqueCss from "./styles/critique.css?inline";
import { styleZone, type StyleZone } from "./lib/style-zone";
import { jeton } from "./design/jetons";
import inter400 from "@fontsource/inter/files/inter-latin-400-normal.woff2?url";
import inter500 from "@fontsource/inter/files/inter-latin-500-normal.woff2?url";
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
import { pageTitle, APP_NAME } from "./domain/brand";
import { installSteadyButtons } from "./lib/steady-buttons";
import { MesureVitesse } from "./components/MesureVitesse";
import { cssRegles } from "./services/regles.server";
import { fieldOf } from "./domain/fields";

/** Constat 59 : pas de relecture après un envoi coupé par le réseau. */
export const shouldRevalidate = skipRevalidateWhenOffline;

export const meta = () => [
  { title: pageTitle() },
  // Outil privé : aucune page n'a à apparaître dans un moteur de recherche.
  { name: "robots", content: "noindex, nofollow" },
];

// Un seul fichier, ensemble.css, réunit les feuilles dans l'ordre.
const STYLES = [ensembleCss];
const SHEETS: Record<StyleZone, string> = {
  outil: ensembleCss,
  client: clientCss,
  entree: entreeCss,
};

/**
 * Constat 19 (15/12/2026) : en connexion lente, la feuille complète bloquait
 * l'affichage 6 à 7 s. La page se peint avec la feuille critique (en ligne),
 * la feuille de la zone arrive en fin de page sans bloquer. Une zone déjà
 * chargée reste : passer de l'entrée à l'outil ne dépouille pas la page.
 */
function useZoneSheets() {
  const zone = styleZone(useMatches().map((m) => m.id));
  const [seen, setSeen] = useState<StyleZone[]>([zone]);
  useEffect(() => {
    setSeen((s) => (s.includes(zone) ? s : [...s, zone]));
  }, [zone]);
  return (seen.includes(zone) ? seen : [...seen, zone]).map((z) => SHEETS[z]);
}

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
    // Règles du design changées sur /mark : posées en :root après les feuilles.
    regles: await cssRegles(),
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
    const docLang = fieldOf(matches[i].data, "docLang");
    if (isLang(docLang)) return docLang;
  }
  return root?.lang ?? "fr";
}

// Vercel : une seule fonction pour toute l'app, assez longue et large pour le PDF
// (Chromium). Une config par route coupait l'app en deux fonctions.
export const config = { maxDuration: 60, memory: 2048 };

export default function App() {
  const root = useRouteLoaderData<typeof loader>("root");
  const nonce = useNonce();
  const lang = usePageLang();
  const sheets = useZoneSheets();
  useEffect(() => installSteadyButtons(), []);
  return (
    <html lang={lang}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content={VIEWPORT} />
        <meta name="theme-color" content={jeton("--couleur-ffffff")} />
        <meta name="color-scheme" content="light" />
        <Meta />
        <style dangerouslySetInnerHTML={{ __html: critiqueCss }} />
        {sheets.map((href) => (
          <link key={href} rel="preload" as="style" href={href} />
        ))}
        {/* Les deux graisses du texte courant partent avec la feuille de style,
            sans attendre qu'elle soit lue : le texte s'affiche d'emblée dans
            sa police. */}
        {[inter400, inter500].map((href) => (
            <link key={href} rel="preload" as="font" type="font/woff2" href={href} crossOrigin="anonymous" />
          ))}
        <Links />
        {root?.regles ? (
          <style id="regles-mark" nonce={nonce} dangerouslySetInnerHTML={{ __html: root.regles }} />
        ) : null}
      </head>
      <body>
        <LangProvider lang={lang}>
          <ToastProvider>
            <Outlet />
          </ToastProvider>
        </LangProvider>
        {sheets.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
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
        <meta name="theme-color" content={jeton("--couleur-ffffff")} />
        <meta name="color-scheme" content="light" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{missing ? t("Page introuvable") : t("Erreur")} · Mikado Pro</title>
        {STYLES.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
      </head>
      <body>
        <main className="workspace error-page">
          <div className="error-card">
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
