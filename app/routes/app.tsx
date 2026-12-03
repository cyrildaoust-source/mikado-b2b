import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import {
  Form,
  NavLink,
  Outlet,
  isRouteErrorResponse,
  useLocation,
  useLoaderData,
  useNavigation,
  useRouteError,
  useRouteLoaderData,
} from "react-router";
import { useEffect, useRef, useState } from "react";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { canCreateQuotes, context } from "../services/context.server";
import { priceView, proPricing } from "../services/pro-price.server";
import type { PriceView, ProPricing } from "../domain/pro";
import { FinishChooserHost } from "../components/catalog/FinishChooser";
import { HEARTBEAT_MS } from "../domain/activity";

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    demo: c.demo,
    embedded: c.embedded,
    user: c.user,
    canQuote: canCreateQuotes(c),
    pro: await proPricing(request, c),
    view: c.embedded ? ("htva" as PriceView) : priceView(request),
    // Suivi d'usage : comptes architecte de l'outil pro seulement.
    track: !c.demo && !c.embedded && !!c.user && c.user.role !== "admin",
    // Mentions du pied de page : numéro de TVA de Mikado Deco s'il est réglé.
    vat: process.env.SELLER_VAT || "",
  };
}
export default function App() {
  const { apiKey, demo, embedded, user, pro, view, canQuote, track, vat } =
    useLoaderData<typeof loader>();
  useActivity(track);
  if (embedded)
    return (
      <AppProvider embedded apiKey={apiKey}>
        <Outlet />
        <FinishChooserHost />
      </AppProvider>
    );
  return (
    <div className="pro-app">
      <ProNav demo={demo} user={user} pro={pro} view={view} canQuote={canQuote} />
      <Outlet />
      <ProFooter vat={vat} />
      <FinishChooserHost />
    </div>
  );
}

const SAMPLES = ["lin", "chene", "travertin", "laiton", "marbre"];

/** Pied de page (Cyril, 03/12/2026) : bandeau noir avec la boutique, le
 * contact et les mentions légales. Une lisière d'échantillons de matière le
 * relie aux classes de l'accueil. */
function ProFooter({ vat }: { vat: string }) {
  return (
    <footer className="pro-footer">
      <div className="pro-footer-samples" aria-hidden="true">
        {SAMPLES.map((m) => (
          <span key={m} className={`mat-${m}`} />
        ))}
      </div>
      <div className="pro-footer-inner">
        <p className="pro-footer-mark">
          Mikado Deco
          <span>Design d'intérieur · Uccle</span>
        </p>
        <div className="pro-footer-cols">
          <section>
            <h2>Showroom</h2>
            <p>
              Rue du Doyenné 75
              <br />
              1180 Uccle, Bruxelles
            </p>
          </section>
          <section>
            <h2>Contact</h2>
            <p>
              <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a>
              <br />
              <a href="https://www.mikadodeco.be" target="_blank" rel="noreferrer">
                mikadodeco.be
              </a>
            </p>
          </section>
          <section>
            <h2>Espace architectes</h2>
            <p>
              <a href="/conditions">Conditions d'utilisation</a>
              <br />
              <a
                href="https://www.mikadodeco.be/conditions-generales-de-vente"
                target="_blank"
                rel="noreferrer"
              >
                Conditions générales de vente
              </a>
            </p>
          </section>
        </div>
        <p className="pro-footer-legal">
          © {new Date().getFullYear()} Mikado Deco · Rue du Doyenné 75, 1180 Uccle
          {vat ? ` · TVA ${vat}` : ""}
        </p>
      </div>
    </footer>
  );
}

let lastSignal = { key: "", at: 0 };
/** Envoie un signal du suivi d'usage ; un échec est ignoré. Le même signal
 * répété dans la seconde (effet rejoué par React) n'est envoyé qu'une fois. */
function signal(body: { kind: "page" | "beat" | "error"; path: string; detail?: string }) {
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

/** Prix affiché : HTVA, pro (classe de l'architecte) ou TVAC. Un réglage de
 * l'appareil, sans effet sur les devis ni les PDF. Dans la barre, un menu
 * déroulant qui nomme le prix choisi (Cyril, 03/12/2026) ; dans le panneau du
 * téléphone, la même liste à plat. */
function PriceViewPicker({
  pro,
  view,
  next,
  inline = false,
}: {
  pro: ProPricing | null;
  view: PriceView;
  next: string;
  inline?: boolean;
}) {
  const current = !pro && view === "pro" ? "htva" : view;
  const choices: { value: PriceView; label: string; hint: string }[] = [
    { value: "htva", label: "Prix public HTVA", hint: "Tarif boutique, hors TVA" },
    ...(pro
      ? [
          {
            value: "pro" as const,
            label: "Votre prix pro HTVA",
            hint:
              pro.discount === null
                ? "Classe à confirmer par Mikado Deco"
                : `${pro.className} · ${pro.discount} % de remise`,
          },
        ]
      : []),
    { value: "tvac", label: "Prix public TVAC", hint: "TVA de 21 % comprise" },
  ];
  const chosen = choices.find((c) => c.value === current) ?? choices[0];
  const list = (
    <div className="price-menu-list" role="group" aria-label="Prix affichés">
      {choices.map((c) => (
        <button
          key={c.value}
          name="view"
          value={c.value}
          aria-pressed={current === c.value}
        >
          <span>{c.label}</span>
          <small>{c.hint}</small>
        </button>
      ))}
    </div>
  );
  return (
    <Form
      method="post"
      action="/app/prix-pro"
      className={`pro-price-toggle${inline ? " price-menu-inline" : ""}`}
      preventScrollReset
      // Le choix fait, le menu se referme.
      onSubmit={(e) => e.currentTarget.querySelector("details")?.removeAttribute("open")}
    >
      <input type="hidden" name="next" value={next} />
      {inline ? (
        <>
          <span className="price-menu-title">Prix affichés</span>
          {list}
        </>
      ) : (
        <details className="action-menu price-menu">
          <summary aria-label={`Prix affichés : ${chosen.label}`}>
            {chosen.label}
          </summary>
          {list}
        </details>
      )}
    </Form>
  );
}

/** Initiales du compte, pour la pastille de la barre. */
function initials(name: string) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2))
    .toUpperCase();
}

/** Compte connecté : la pastille ouvre le nom, le cabinet et la sortie. La
 * marque à gauche reste celle de Mikado Deco, sans se confondre avec le compte. */
function AccountMenu({ user, demo }: { user: NavUser; demo: boolean }) {
  if (!user) return null;
  const role = user.role === "admin" ? "Équipe Mikado Deco" : "Compte architecte";
  return (
    <details className="action-menu account-menu">
      <summary aria-label={`Compte : ${user.name}`}>
        <span className="account-initials" aria-hidden="true">
          {initials(user.name)}
        </span>
      </summary>
      <div>
        <p className="account-head">
          <strong>{user.name}</strong>
          <span>{role}</span>
        </p>
        {user.role !== "admin" && <NavLink to="/app/cabinet">Mon cabinet</NavLink>}
        <a href="/conditions">Conditions d'utilisation</a>
        {!demo && (
          <Form method="post" action="/deconnexion">
            <button>Se déconnecter</button>
          </Form>
        )}
      </div>
    </details>
  );
}

type NavUser = { name: string; role: string } | null | undefined;

/** Barre du haut. Sur téléphone, les liens passent dans un panneau qui
 * s'ouvre sous la barre, par-dessus la page : Échap, un clic en dehors ou
 * un changement de page le referment. */
function ProNav({
  demo,
  user,
  pro,
  view,
  canQuote = true,
}: {
  demo: boolean;
  user: NavUser;
  pro: ProPricing | null;
  view: PriceView;
  canQuote?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  // Menu ouvert : la page derrière ne défile pas.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, [open]);
  // Un seul devis par clic : le bouton attend la réponse du serveur.
  const nav = useNavigation();
  const creating =
    nav.state !== "idle" &&
    nav.formMethod === "POST" &&
    !!nav.formAction?.startsWith("/app?index");
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  useMenus();
  const account = demo ? "Mode local · catalogue fictif" : user?.name;
  return (
    <nav
      className={`pro-nav${open ? " menu-open" : ""}`}
      aria-label="Navigation principale"
    >
      <NavLink
        to="/app"
        end
        className="pro-brand"
        aria-label="Mikado Deco, espace architectes : accueil"
      >
        <span className="mk-wordmark">Mikado Deco</span>
        <span className="mk-space">Espace architectes</span>
      </NavLink>
      <div className="pro-nav-links" id="pro-nav-links">
        <NavLink to="/app" end>
          <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5H9.5v-4h-3v4H3a.5.5 0 0 1-.5-.5z"/></svg>
          Accueil
        </NavLink>
        <NavLink to="/app/devis">
          <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5h5.5L12.5 4.5v9.5a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5z"/><path d="M9.5 1.5v3h3M5.5 8h5M5.5 10.5h5"/></svg>
          {user?.role === "admin" ? "Devis" : "Mes devis"}
        </NavLink>
{canQuote && (
                  <NavLink to="/app/catalogue">
          <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>
          Catalogue
        </NavLink>
        )}
        {user?.role === "admin" && (
          <>
            <NavLink to="/app/marques">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8.6V2.5a.5.5 0 0 1 .5-.5h6.1a1 1 0 0 1 .7.3l4.4 4.4a1 1 0 0 1 0 1.4l-5.6 5.6a1 1 0 0 1-1.4 0L2.3 9.3a1 1 0 0 1-.3-.7z"/><circle cx="5.2" cy="5.2" r=".9"/></svg>
              Marques
            </NavLink>
            <NavLink to="/app/matieres">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.8 6 3.2-6 3.2L2 5z"/><path d="m2 8 6 3.2L14 8M2 11l6 3.2 6-3.2"/></svg>
              Matières
            </NavLink>
            <NavLink to="/app/commandes">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4.5 8 1.5l6.5 3v7L8 14.5l-6.5-3z"/><path d="M1.5 4.5 8 7.5l6.5-3M8 7.5v7"/></svg>
              Commandes
            </NavLink>
            <NavLink to="/app/a-facturer">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="3.5" width="13" height="9" rx="1.5"/><path d="M1.5 6.5h13M4 10h3"/></svg>
              À facturer
            </NavLink>
            <NavLink to="/app/activite">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8.5h3l2-5 3 9 2-4h3"/></svg>
              Activité
            </NavLink>
            <NavLink to="/app/utilisateurs">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="5.5" r="2.5"/><path d="M1.5 13.5c.3-2.4 2.1-4 4.5-4s4.2 1.6 4.5 4M11 3.2a2.5 2.5 0 0 1 0 4.6M12.5 9.9c1.2.6 1.9 1.9 2 3.6"/></svg>
              Accès
            </NavLink>
          </>
        )}
        {user && user.role !== "admin" && (
          <NavLink to="/app/cabinet">
            <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 14V3a.5.5 0 0 1 .5-.5h6a.5.5 0 0 1 .5.5v11M9.5 6.5H13a.5.5 0 0 1 .5.5v7M1.5 14h13M5 5.5h2M5 8h2M5 10.5h2"/></svg>
            Mon cabinet
          </NavLink>
        )}
        {user && (
          <NavLink to="/app/parrainage">
            <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="6" width="12" height="8" rx="1"/><path d="M1.5 4h13v2h-13zM8 4v10M8 4C7 2 5.5 1.5 4.8 2.2 4 3 5 4 8 4zm0 0c1-2 2.5-2.5 3.2-1.8C12 3 11 4 8 4z"/></svg>
            Parrainage
          </NavLink>
        )}
        {open && (
          <div className="pro-nav-account">
            <span className="muted">{account}</span>
            {canQuote && (
              <PriceViewPicker
                pro={pro}
                view={view}
                next={pathname + search}
                inline
              />
            )}
            {!demo && (
              <Form method="post" action="/deconnexion">
                <button>Se déconnecter</button>
              </Form>
            )}
          </div>
        )}
      </div>
      <div className="pro-nav-end">
        {canQuote && (
          <Form method="post" action="/app?index" className="pro-new-quote">
            <button aria-label="Nouveau devis" disabled={creating}>
              <span>
                Nouveau<span className="nav-new-suffix"> devis</span>
              </span>
            </button>
          </Form>
        )}
        {canQuote && (
          <PriceViewPicker pro={pro} view={view} next={pathname + search} />
        )}
        <AccountMenu user={user} demo={demo} />
        <button
          ref={toggle}
          type="button"
          className="pro-nav-toggle"
          aria-expanded={open}
          aria-controls="pro-nav-links"
          onClick={() => setOpen(!open)}
        >
          {open ? "Fermer" : "Menu"}
        </button>
      </div>
      {open && (
        <div
          className="pro-nav-scrim"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      )}
    </nav>
  );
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
      const r = pop.getBoundingClientRect();
      if (r.right > window.innerWidth - 8 || r.left < 8) pop.classList.add("flip");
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
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const track = !!app?.track;
  // Suivi : une page d'erreur montre où l'architecte a buté.
  useEffect(() => {
    if (track)
      signal({ kind: "error", path: location.pathname, detail: String(status) });
  }, [track, status]);
  const detail =
    isRouteErrorResponse(error) && typeof error.data === "string"
      ? error.data
      : "";
  const title =
    status === 404
      ? "Page introuvable"
      : status === 403 || status === 401
        ? "Accès réservé"
        : "Une erreur est survenue";
  const text =
    status === 404
      ? detail && detail !== "Not Found"
        ? `${detail}. Il a peut-être été supprimé, ou le lien est incomplet.`
        : "Cette adresse ne mène à aucune page de l'outil. Le lien est peut-être incomplet."
      : status === 403 || status === 401
        ? detail || "Cette page est réservée à Mikado Deco."
        : "Rechargez la page. Si le problème persiste, prévenez Mikado Deco.";
  const body = (
    <main className="workspace error-page">
      <div className="error-card">
        <p className="error-code">
          {status === 500 ? "Erreur" : `Erreur ${status}`}
        </p>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="error-actions">
          <a
            className="button primary"
            href={app && !app.embedded ? "/app/devis" : "/app"}
          >
            Voir les devis
          </a>
          {app?.canQuote !== false && (
            <a className="button" href="/app/catalogue">
              Ouvrir le catalogue
            </a>
          )}
        </div>
      </div>
    </main>
  );
  if (!app || app.embedded) return body;
  return (
    <div className="pro-app">
      <ProNav demo={app.demo} user={app.user} pro={null} view="htva" canQuote={app.canQuote} />
      {body}
    </div>
  );
}
export const headers: HeadersFunction = (args) => boundary.headers(args);
