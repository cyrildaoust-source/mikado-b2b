import { ToastProvider } from "./components/ui/Toast";
import { useEffect, useState } from "react";
import { useNonce } from "./lib/nonce";
import { skipRevalidateWhenOffline } from "./lib/offline";
import type { LoaderFunctionArgs, MiddlewareFunction } from "react-router";
import ensembleCss from "./styles/racine.css?url";
import plancheCss from "./styles/racine-planche.css?inline";
import carnetCss from "./styles/racine-carnet.css?inline";
import clientCss from "./styles/racine-client.css?url";
import entreeCss from "./styles/racine-entree.css?url";
import critiqueCss from "./styles/critique.css?inline";
import { editorFor, styleZone, type StyleZone } from "./lib/style-zone";
import { jeton } from "./design/jetons";
import inter from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";
import cormorant from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2?url";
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
// Le titre principal est commun aux deux espaces.
const CORMORANT_PAGES = new Set([
  "routes/app._index",
  "routes/app.admin",
  "routes/app.statistiques",
  "routes/app.commandes",
  "routes/app.a-facturer",
  "routes/app.activite",
  "routes/app.activite_.$id",
  "routes/app.matieres",
  "routes/app.utilisateurs",
  "routes/app.catalogue._index",
  "routes/app.demandes",
  "routes/app.devis",
  "routes/app.echantillons",
  "routes/app.echantillons_.magasin",
  "routes/app.inspirations",
  "routes/app.marques",
  "routes/app.parrainage",
  "routes/app.showroom",
]);
// Les pages publiques ont la feuille critique dans le HTML. À l'hydratation
// on la garde sans envoyer une deuxième copie dans le JavaScript.
const criticalStyle = import.meta.env.SSR || import.meta.env.DEV
  ? `@layer theme, base, mikado, components, utilities; @layer mikado {${critiqueCss}}`
  : document.getElementById("critique")?.textContent ?? "";
// Un dessin ouvert directement contient déjà sa feuille dans le document.
// Au premier rendu client, réutiliser celle du serveur sans la livrer en JS.
const editorStyles = import.meta.env.SSR
  ? { planche: plancheCss, carnet: carnetCss }
  : {
      planche: document.getElementById("style-planche")?.textContent,
      carnet: document.getElementById("style-carnet")?.textContent,
    };
const SHEETS: Record<Exclude<StyleZone, "dessin">, string> = {
  outil: ensembleCss,
  client: clientCss,
  entree: entreeCss,
};

// À la sortie d'un dessin ouvert directement, attendre la feuille de l'outil
// en parallèle des données. Sinon le devis s'affiche un instant sans styles.
export const clientMiddleware: MiddlewareFunction[] = [
  async ({ request, pattern }, next) => {
    const path = pattern.replace(/^\//, "");
    const carnet = path === "app/carnets/:id";
    const planche = path === "app/quotes/:id/moodboard";
    if (
      request.method !== "GET" ||
      (path !== "app" && !path.startsWith("app/") && path !== "connexion" && path !== "mark") ||
      path === "app/recherche" ||
      (carnet && editorStyles.carnet) ||
      (planche && editorStyles.planche) ||
      (!document.querySelector("#style-planche,#style-carnet") &&
        (!(carnet || planche) || document.querySelector(`link[rel="stylesheet"][href="${ensembleCss}"]`)))
    ) return next();

    const link = document.createElement("link");
    if (!link.relList.supports("preload")) return next();
    link.rel = "preload";
    link.as = "style";
    link.href = path === "connexion" ? entreeCss : ensembleCss;
    // Si le préchargement échoue ou reste en suspens, rendre la main au
    // navigateur. Le lien stylesheet de la page reprendra le chargement.
    if (request.signal.aborted) return next();
    const ready = new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        request.signal.removeEventListener("abort", finish);
        resolve();
      };
      const timer = setTimeout(finish, 5000);
      link.onload = link.onerror = finish;
      request.signal.addEventListener("abort", finish, { once: true });
    });
    document.head.appendChild(link);
    try {
      const [result] = await Promise.all([next(), ready]);
      return result;
    } finally {
      link.remove();
    }
  },
];

// En venant du devis la feuille complète contient déjà les deux éditeurs.
// En passant directement d'un éditeur à l'autre, la feuille complète prend le relais.
function useZoneSheets() {
  const routes = useMatches().map((m) => m.id);
  const current = styleZone(routes);
  const editor = editorFor(routes.at(-1));
  const zone = editor && !editorStyles[editor] ? "outil" : current;
  const [seen, setSeen] = useState<StyleZone[]>([zone]);
  useEffect(() => {
    setSeen((s) => (s.includes(zone) ? s : [...s, zone]));
  }, [zone]);
  const active = seen.includes(zone) ? seen : [...seen, zone];
  // En revenant avec le bouton Précédent, le dessin reste habillé même si
  // le réseau a coupé avant le chargement de la feuille du devis.
  const inline = zone === "dessin" ? editor : null;
  const sheets = inline ? [] : active.filter((z) => z !== "dessin").map((z) => SHEETS[z]);
  return { sheets, inline, route: routes.at(-1) } as const;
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
  const app = useRouteLoaderData<typeof import("./routes/app").loader>("routes/app");
  const nonce = useNonce();
  const lang = usePageLang();
  useDictionary(lang);
  const { sheets, inline, route } = useZoneSheets();
  const titleFont = app?.user && route && (
    CORMORANT_PAGES.has(route) ||
    (app.user.role === "admin" && (route === "routes/app.cabinet" || route === "routes/app.pratique"))
  );
  const outil = sheets.find((href) => href === ensembleCss);
  useEffect(() => installSteadyButtons(), []);
  return (
    <html lang={lang}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content={VIEWPORT} />
        <meta name="theme-color" content={jeton("--couleur-ffffff")} />
        <meta name="color-scheme" content="light" />
        <Meta />
        {inline && <link rel="preload" as="font" type="font/woff2" href={inter} crossOrigin="anonymous" />}
        {titleFont && <link rel="preload" as="font" type="font/woff2" href={cormorant} crossOrigin="anonymous" />}
        {inline ? (
          <style id={`style-${inline}`} nonce={nonce} dangerouslySetInnerHTML={{ __html: editorStyles[inline] ?? "" }} />
        ) : outil ? (
          <link rel="stylesheet" href={outil} />
        ) : (
          <style id="critique" nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: criticalStyle }} />
        )}
        {sheets.filter((href) => href !== outil).map((href) => (
          <link key={href} rel="preload" as="style" href={href} />
        ))}
        {!inline && <link rel="preload" as="font" type="font/woff2" href={inter} crossOrigin="anonymous" />}
        <Links nonce={nonce} />
        {/* La feuille du devis contient la police. Lancer son décodage avant
            le corps de page évite une première image mesurée avec Georgia. */}
        {route === "routes/app.quotes.$id" && (
          <script nonce={nonce} dangerouslySetInnerHTML={{
            __html: 'document.fonts?.forEach(face => { if (face.family === "CormorantDevis") face.load().catch(() => {}) })',
          }} />
        )}
      </head>
      <body>
        <LangProvider lang={lang}>
          <ToastProvider>
            <Outlet />
          </ToastProvider>
        </LangProvider>
        {sheets.filter((href) => href !== outil).map((href) => (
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
