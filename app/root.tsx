import { ToastProvider } from "./components/ui/Toast";
import { useEffect, useState } from "react";
import { useNonce } from "./lib/nonce";
import { skipRevalidateWhenOffline } from "./lib/offline";
import type { LoaderFunctionArgs } from "react-router";
import ensembleCss from "./styles/racine.css?url";
import clientCss from "./styles/racine-client.css?url";
import entreeCss from "./styles/racine-entree.css?url";
import critiqueCss from "./styles/critique.css?inline";
import { styleZone, type StyleZone } from "./lib/style-zone";
import { jeton } from "./design/jetons";
import inter400 from "@fontsource/inter/files/inter-latin-400-normal.woff2?url";
import inter500 from "@fontsource/inter/files/inter-latin-500-normal.woff2?url";
import inter600 from "@fontsource/inter/files/inter-latin-600-normal.woff2?url";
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
import { pageLangs, translate, type Lang } from "./i18n/core";
import { requestLang } from "./i18n/lang.server";
import { LangProvider, useDictionary } from "./i18n/react";
import { pageTitle, APP_NAME } from "./domain/brand";
import { installSteadyButtons } from "./lib/steady-buttons";
import { MesureVitesse } from "./components/MesureVitesse";
import { cssRegles } from "./services/regles.server";

export const shouldRevalidate = skipRevalidateWhenOffline;

export const meta = () => [
  { title: pageTitle() },
  { name: "robots", content: "noindex, nofollow" },
];

// Un seul fichier, ensemble.css, réunit les feuilles dans l'ordre.
const STYLES = [ensembleCss];
// Les pages publiques ont la feuille critique dans le HTML. À l'hydratation
// on la garde sans envoyer une deuxième copie dans le JavaScript.
const criticalStyle = import.meta.env.SSR || import.meta.env.DEV
  ? `@layer theme, base, mikado, components, utilities; @layer mikado {${critiqueCss}}`
  : document.getElementById("critique")?.textContent ?? "";
const SHEETS: Record<StyleZone, string> = {
  outil: ensembleCss,
  client: clientCss,
  entree: entreeCss,
};

// Les pages publiques peuvent se peindre avec la feuille critique. Dans
// l'outil, le premier écran varie par route, la feuille complète fixe sa géométrie.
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
    insights: process.env.VERCEL === "1",
  };
}

function usePageLang(): Lang {
  const root = useRouteLoaderData<typeof loader>("root");
  const matches = useMatches();
  for (let i = matches.length - 1; i >= 0; i--) {
    const { docLang } = pageLangs(matches[i].data);
    if (docLang) return docLang;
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
  useDictionary(lang);
  const sheets = useZoneSheets();
  const outil = sheets.includes(ensembleCss);
  useEffect(() => installSteadyButtons(), []);
  return (
    <html lang={lang}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content={VIEWPORT} />
        <meta name="theme-color" content={jeton("--couleur-ffffff")} />
        <meta name="color-scheme" content="light" />
        <Meta />
        {outil ? (
          <link rel="stylesheet" href={ensembleCss} />
        ) : (
          <style id="critique" nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: criticalStyle }} />
        )}
        {sheets.filter((href) => href !== ensembleCss).map((href) => (
          <link key={href} rel="preload" as="style" href={href} />
        ))}
        {(outil ? [inter400, inter500, inter600] : [inter400, inter500]).map((href) => (
          <link key={href} rel="preload" as="font" type="font/woff2" href={href} crossOrigin="anonymous" />
        ))}
        <Links nonce={nonce} />
      </head>
      <body>
        <LangProvider lang={lang}>
          <ToastProvider>
            <Outlet />
          </ToastProvider>
        </LangProvider>
        {sheets.filter((href) => href !== ensembleCss).map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
        {root?.regles ? (
          <style id="regles-mark" nonce={nonce} dangerouslySetInnerHTML={{ __html: root.regles }} />
        ) : null}
        {root?.insights && <MesureVitesse />}
        <ScrollRestoration nonce={nonce} />
        <Scripts nonce={nonce} />
      </body>
    </html>
  );
}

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
