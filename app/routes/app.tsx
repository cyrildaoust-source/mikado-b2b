import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { skipRevalidateWhenOffline } from "../lib/offline";
import {
  Form,
  redirect,
  NavLink,
  Outlet,
  isRouteErrorResponse,
  useLocation,
  useLoaderData,
  useMatches,
  useRouteError,
  useRouteLoaderData,
} from "react-router";
import { useEffect } from "react";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { canCreateQuotes, context } from "../services/context.server";
import {
  presentation,
  priceView,
  proPricing,
} from "../services/pro-price.server";
import { presentationBlocks } from "../domain/pro";
import type { PriceView } from "../domain/pro";
import { FinishChooserHost } from "../components/catalog/FinishChooser";
import { HEARTBEAT_MS } from "../domain/activity";
import { SHOWROOM_ENABLED } from "../domain/showroom";
import { useT } from "../i18n/react";
import { UndoHost } from "../components/ui/undo";
import { CommandPalette } from "../components/ui/CommandPalette";
import { ProNav } from "../components/shell/ProNav";
import { Button } from "~/components/ui/button";
/** Constat 59 : pas de relecture du cadre après un envoi coupé par le réseau. */
export const shouldRevalidate = skipRevalidateWhenOffline;

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  // Constat 13 : en présentation, seules les pages sans données d'autres
  // clients ni prix d'achat s'ouvrent ; le reste ramène au catalogue.
  const showing = !c.embedded && presentation(request);
  if (showing && presentationBlocks(new URL(request.url).pathname))
    throw redirect("/app/catalogue");
  return {
    presentation: showing,
    apiKey: process.env.SHOPIFY_API_KEY || "",
    demo: c.demo,
    embedded: c.embedded,
    user: c.user,
    canQuote: canCreateQuotes(c),
    pro: await proPricing(request, c),
    view: c.embedded ? ("htva" as PriceView) : priceView(request),
    // Suivi d'usage : comptes architecte de l'outil pro seulement.
    track: !c.demo && !c.embedded && !!c.user && c.user.role !== "admin",
  };
}
export default function App() {
  const {
    apiKey,
    demo,
    embedded,
    user,
    canQuote,
    track,
    presentation,
  } = useLoaderData<typeof loader>();
  useActivity(track);
  useMenus();
  useScrollbarGutter();
  // Éditeur (mood board) : la page prend toute la place à côté du menu,
  // sans pied de page.
  const editor = useMatches().some(
    (m) => (m.handle as { editor?: boolean } | undefined)?.editor,
  );
  if (embedded)
    return (
      <AppProvider embedded apiKey={apiKey}>
        <Outlet />
        <FinishChooserHost />
      </AppProvider>
    );
  return (
    <>
    <div className={editor ? "pro-app pro-app-editor" : "pro-app"}>
      <SkipLink />
      {presentation ? (
        <PresentationBar />
      ) : (
        <ProNav demo={demo} user={user} canQuote={canQuote} />
      )}
      <Outlet />
      <FinishChooserHost />
      {/* Audit, constats 2 et 18 : toasts, annulation (Cmd+Z), palette Cmd+K. */}
      <UndoHost />
      {user && !presentation && (
        <CommandPalette
          admin={user.role === "admin"}
          canQuote={canQuote}
          showroom={SHOWROOM_ENABLED}
        />
      )}
    </div>
    </>
  );
}

/**
 * Lien d'évitement (relecture 5, défaut 30) : premier arrêt de tabulation,
 * invisible jusqu'au focus, il mène au contenu de la page (<main
 * id="contenu">) sans passer par les onze entrées du menu. Le focus est posé
 * sur la page sans changer l'adresse : le routeur ne recharge rien.
 */
function SkipLink() {
  const { t } = useT();
  return (
    <a
      href="#contenu"
      className="skip-link sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-calque) focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:no-underline focus-visible:ring-[3px] focus-visible:ring-ring/60"
      onClick={(e) => {
        const main =
          document.getElementById("contenu") ?? document.querySelector("main");
        if (!main) return;
        e.preventDefault();
        if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
        main.focus();
        main.scrollIntoView({ block: "start" });
      }}
    >
      {t("Aller au contenu")}
    </a>
  );
}

/**
 * Constat 13 : barre du mode présentation, à la place de la navigation. La
 * sortie demande une case cochée : un clic de passage ne suffit pas.
 */
function PresentationBar() {
  const { pathname } = useLocation();
  const { t } = useT();
  return (
    <header className="presentation-bar" role="banner">
      <span className="presentation-mark">{t("Mode présentation")}</span>
      <span className="muted">
        {t("Prix publics seulement")}
      </span>
      <nav aria-label={t("Pages ouvertes")}>
        <NavLink to="/app/catalogue">{t("Catalogue")}</NavLink>
        <NavLink to="/app/marques">{t("Marques")}</NavLink>
        <NavLink to="/app/selection">{t("Sélection")}</NavLink>
      </nav>
      <Form
        method="post"
        action="/app/presentation"
        className="presentation-exit"
      >
        <input type="hidden" name="mode" value="off" />
        <input type="hidden" name="next" value={pathname} />
        <label className="check">
          <input type="checkbox" name="confirm" required />
          {t("Le client ne voit plus l'écran")}
        </label>
        <Button variant="outline">{t("Quitter la présentation")}</Button>
      </Form>
    </header>
  );
}

let lastSignal = { key: "", at: 0 };
/** Envoie un signal du suivi d'usage ; un échec est ignoré. Le même signal
 * répété dans la seconde (effet rejoué par React) n'est envoyé qu'une fois. */
function signal(body: {
  kind: "page" | "beat" | "error";
  path: string;
  detail?: string;
}) {
  const key = `${body.kind}:${body.path}`,
    now = Date.now();
  if (key === lastSignal.key && now - lastSignal.at < 1000) return;
  lastSignal = { key, at: now };
  fetch("/suivi", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
    credentials: "same-origin",
  }).catch(() => {});
}

/**
 * Suivi d'usage (conditions d'utilisation, /conditions) : chaque page ouverte,
 * puis un signal par minute tant que l'onglet est visible. Le retour sur un
 * onglet resté caché compte comme une page ouverte.
 */
function useActivity(enabled: boolean) {
  const { pathname } = useLocation();
  useEffect(() => {
    if (enabled) signal({ kind: "page", path: pathname });
  }, [enabled, pathname]);
  useEffect(() => {
    if (!enabled) return;
    const visible = () => document.visibilityState === "visible";
    const beat = setInterval(() => {
      if (visible()) signal({ kind: "beat", path: location.pathname });
    }, HEARTBEAT_MS);
    const onVisibility = () => {
      if (visible()) signal({ kind: "page", path: location.pathname });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);
}

/**
 * Relecture 4, défaut 2 : une fenêtre, un tiroir ou la palette retirent la
 * gouttière de la barre de défilement (le voile couvre alors toute la
 * fenêtre). La page derrière ne doit pas bouger : body reçoit, pendant le
 * verrou, une marge intérieure égale à la gouttière mesurée avant
 * (coquille.css, --gouttiere). Radix mesure innerWidth - clientWidth, qui
 * vaut 0 quand la gouttière est réservée sur html : sa propre compensation
 * est neutralisée.
 */
function useScrollbarGutter() {
  const { pathname } = useLocation();
  useEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      if (document.body.hasAttribute("data-scroll-locked")) return;
      const gutter = Math.max(
        0,
        Math.round(window.innerWidth - document.body.getBoundingClientRect().width),
      );
      root.style.setProperty("--gouttiere", `${gutter}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [pathname]);
}

/** Menus déroulants (details) : un seul ouvert à la fois, fermés par Échap
 * (le focus revient sur le menu) ou par un clic en dehors. */
function useMenus() {
  useEffect(() => {
    const menus = () =>
      document.querySelectorAll<HTMLDetailsElement>(
        "details.action-menu[open], details.brand-picker[open]",
      );
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      menus().forEach((d) => {
        d.open = false;
        d.querySelector("summary")?.focus();
      });
    };
    const onDown = (e: PointerEvent) => {
      menus().forEach((d) => {
        if (!d.contains(e.target as Node)) d.open = false;
      });
    };
    const onToggle = (e: Event) => {
      const d = e.target as HTMLDetailsElement;
      if (!d.open || !d.matches?.(".action-menu, .brand-picker")) return;
      menus().forEach((m) => m !== d && (m.open = false));
      // Le menu reste dans l'écran : il s'ouvre du côté où il a la place.
      const pop = d.querySelector<HTMLElement>(":scope > div");
      if (!pop) return;
      pop.classList.remove("flip");
      // Bornes : l'écran, ou le volet qui défile et rognerait le menu
      // (catalogue à côté du devis).
      let left = 8,
        right = window.innerWidth - 8;
      for (let el = d.parentElement; el && el !== document.body; el = el.parentElement) {
        const o = getComputedStyle(el);
        if (!/auto|scroll/.test(o.overflowX + o.overflowY)) continue;
        const b = el.getBoundingClientRect();
        left = Math.max(left, b.left);
        right = Math.min(right, b.right);
        break;
      }
      const r = pop.getBoundingClientRect();
      if (r.right > right || r.left < left) pop.classList.add("flip");
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("toggle", onToggle, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("toggle", onToggle, true);
    };
  }, []);
}
export function ErrorBoundary() {
  const error = useRouteError();
  if (
    isRouteErrorResponse(error) &&
    typeof error.data === "string" &&
    error.data.includes("<")
  )
    // Les réponses d'authentification Shopify portent du HTML à exécuter.
    return boundary.error(error);
  return <ErrorPage error={error} />;
}

/** Page d'erreur dans le cadre de l'outil : la barre du haut reste là quand
 * elle peut s'afficher, et deux chemins ramènent au travail. */
function ErrorPage({ error }: { error: unknown }) {
  const app = useRouteLoaderData<typeof loader>("routes/app");
  const { t } = useT();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const track = !!app?.track;
  // Suivi : une page d'erreur montre où l'architecte a buté.
  useEffect(() => {
    if (track)
      signal({
        kind: "error",
        path: location.pathname,
        detail: String(status),
      });
  }, [track, status]);
  const detail =
    isRouteErrorResponse(error) && typeof error.data === "string"
      ? error.data
      : "";
  const title =
    status === 404
      ? t("Page introuvable")
      : status === 403 || status === 401
        ? t("Accès réservé")
        : t("Une erreur est survenue");
  const text =
    status === 404
      ? detail && detail !== "Not Found"
        ? `${t(detail)}. ${t("Supprimé, ou lien incomplet.")}`
        : t("Le lien est peut-être incomplet.")
      : status === 403 || status === 401
        ? t(detail || "Cette page est réservée à Mikado Deco.")
        : t("Rechargez la page, ou prévenez Mikado Pro.");
  const body = (
    <main id="contenu" className="workspace error-page">
      <div className="error-card">
        <p className="error-code">
          {status === 500 ? t("Erreur") : t("Erreur {status}", { status })}
        </p>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="error-actions">
          <a
            className="button primary"
            href={app && !app.embedded ? "/app/devis" : "/app"}
          >
            {t("Voir les devis")}
          </a>
          {app?.canQuote !== false && (
            <a className="button" href="/app/catalogue">
              {t("Ouvrir le catalogue")}
            </a>
          )}
        </div>
      </div>
    </main>
  );
  if (!app || app.embedded) return body;
  return (
    <div className="pro-app">
      <SkipLink />
      <ProNav demo={app.demo} user={app.user} canQuote={app.canQuote} />
      {body}
    </div>
  );
}
export const headers: HeadersFunction = (args) => boundary.headers(args);
