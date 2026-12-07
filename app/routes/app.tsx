import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { SALES_TERMS_URL } from "../domain/legal";
import { skipRevalidateWhenOffline } from "../lib/offline";
import {
  Form,
  redirect,
  Link,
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
import {
  presentation,
  priceView,
  proPricing,
} from "../services/pro-price.server";
import { presentationBlocks } from "../domain/pro";
import type { PriceView, ProPricing } from "../domain/pro";
import { FinishChooserHost } from "../components/catalog/FinishChooser";
import { HEARTBEAT_MS } from "../domain/activity";
import { initials } from "../domain/account";
import { APP_NAME } from "../domain/brand";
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
    // Mentions du pied de page : numéro de TVA de Mikado Deco s'il est réglé.
    vat: process.env.SELLER_VAT || "",
  };
}
export default function App() {
  const {
    apiKey,
    demo,
    embedded,
    user,
    pro,
    view,
    canQuote,
    track,
    vat,
    presentation,
  } = useLoaderData<typeof loader>();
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
      {presentation ? (
        <PresentationBar />
      ) : (
        <ProNav
          demo={demo}
          user={user}
          pro={pro}
          view={view}
          canQuote={canQuote}
        />
      )}
      <Outlet />
      <ProFooter vat={vat} />
      <FinishChooserHost />
    </div>
  );
}

/**
 * Constat 13 : barre du mode présentation, à la place de la navigation. La
 * sortie demande une case cochée : un clic de passage ne suffit pas.
 */
function PresentationBar() {
  const { pathname } = useLocation();
  return (
    <header className="presentation-bar" role="banner">
      <span className="presentation-mark">Mode présentation</span>
      <span className="muted">
        Prix publics seulement · ni prix d'achat, ni remise, ni autres clients
      </span>
      <nav aria-label="Pages ouvertes">
        <NavLink to="/app/catalogue">Catalogue</NavLink>
        <NavLink to="/app/marques">Marques</NavLink>
        <NavLink to="/app/selection">Sélection</NavLink>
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
          Le client ne voit plus l'écran
        </label>
        <button>Quitter la présentation</button>
      </Form>
    </header>
  );
}

/** Bas de page (Cyril, 03/12/2026) : une ligne discrète, l'outil reste une
 * application. Le détail est dans « Mon compte ». */
function ProFooter({ vat }: { vat: string }) {
  return (
    <footer className="pro-footer">
      <span>
        Mikado Deco · Rue du Doyenné 75, 1180 Uccle{vat ? ` · TVA ${vat}` : ""}
      </span>
      <a href="mailto:shop@mikadodeco.be">shop@mikadodeco.be</a>
      <a href="/conditions">Conditions d'utilisation</a>
      <a href="/mentions-legales">Mentions légales</a>
      <a href={SALES_TERMS_URL} target="_blank" rel="noreferrer">
        Conditions de vente
      </a>
    </footer>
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

/** Prix affiché : HTVA, pro (statut de l'architecte) ou TVAC. Un réglage de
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
    {
      value: "htva",
      label: "Prix public HTVA",
      hint: "Tarif boutique, hors TVA",
    },
    ...(pro
      ? [
          {
            value: "pro" as const,
            label: "Votre prix pro HTVA",
            hint:
              pro.discount === null
                ? "Statut à confirmer par Mikado Deco"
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
      {/* Constat 13 : devant un client, tout masquer d'un coup. */}
      <button name="mode" value="on" formAction="/app/presentation">
        <span>Mode présentation</span>
        <small>Prix publics seulement, jusqu'à la sortie</small>
      </button>
    </div>
  );
  return (
    <Form
      method="post"
      action="/app/prix-pro"
      className={`pro-price-toggle${inline ? " price-menu-inline" : ""}`}
      preventScrollReset
      // Le choix fait, le menu se referme.
      onSubmit={(e) =>
        e.currentTarget.querySelector("details")?.removeAttribute("open")
      }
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

/** Compte connecté, en bas de la colonne (comme dans Shopify) : un menu
 * qui s'ouvre vers le haut, avec les prix affichés, le mode présentation,
 * « Mon compte » et la déconnexion. Les prix quittent la colonne, où leur
 * bouton encombrait (Cyril, 07/12/2026). */
function AccountMenu({
  user,
  demo,
  price,
}: {
  user: NavUser;
  demo: boolean;
  price: React.ReactNode;
}) {
  if (!user) return null;
  return (
    <details className="action-menu account-menu">
      <summary className="account-link" title={user.name}>
        <span className="account-initials" aria-hidden="true">
          {initials(user.name)}
        </span>
        <span className="account-name">{user.name}</span>
      </summary>
      <div className="account-menu-panel">
        {price}
        <div className="account-menu-links">
          {user.role !== "admin" && <Link to="/app/compte">Mon compte</Link>}
          {!demo && (
            <Form method="post" action="/deconnexion">
              <button>Se déconnecter</button>
            </Form>
          )}
        </div>
      </div>
    </details>
  );
}

type NavUser = { name: string; role: string } | null | undefined;

/** Barre du haut. Sur téléphone, les liens passent dans un panneau qui
 * s'ouvre sous la barre, par-dessus la page : Échap, un clic en dehors ou
 * un changement de page le referment. */
/**
 * Éléments à neutraliser pendant que le menu est ouvert : tout ce qui
 * entoure la barre jusqu'au corps de page, et dans la barre tout ce qui ne
 * contient pas un élément gardé (les liens du menu, le bouton « Fermer »).
 */
function backgroundOf(nav: HTMLElement, keep: (HTMLElement | null)[]) {
  const kept = keep.filter((k): k is HTMLElement => !!k);
  const out: HTMLElement[] = [];
  const walk = (el: HTMLElement) => {
    for (const child of Array.from(el.children) as HTMLElement[]) {
      if (kept.includes(child)) continue;
      if (kept.some((k) => child.contains(k))) walk(child);
      else if (!child.classList.contains("pro-nav-scrim")) out.push(child);
    }
  };
  walk(nav);
  for (let el: HTMLElement | null = nav; el && el !== document.body; el = el.parentElement)
    for (const sib of Array.from(el.parentElement?.children ?? []) as HTMLElement[])
      if (sib !== el && !(sib instanceof HTMLScriptElement)) out.push(sib);
  return out;
}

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
  const admin = user?.role === "admin";
  // Grand écran : barre latérale sombre comme l'admin Shopify (Cyril,
  // 07/12/2026), ouverte ou réduite aux icônes d'un clic (logo ou bouton du
  // haut), choix gardé ; tablette et téléphone : tiroir « Menu ».
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("mikado-menu") === "icones");
    } catch {}
  }, []);
  const collapse = (next: boolean) => {
    setCollapsed(next);
    try {
      localStorage.setItem("mikado-menu", next ? "icones" : "ouvert");
    } catch {}
  };
  // Section ouverte : ses sous-pages s'affichent dessous, comme dans Shopify.
  const within = (...roots: string[]) =>
    roots.some((r) => pathname === r || pathname.startsWith(`${r}/`));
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
  // Constat 52 : menu ouvert, le focus va au premier lien et la page
  // derrière (et le reste de la barre, sauf « Fermer ») sort du parcours au
  // clavier. À la fermeture, le focus revient sur le bouton.
  const navRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    const nav = navRef.current;
    if (!open || !nav) {
      if (wasOpen.current && !open && document.activeElement === document.body)
        toggle.current?.focus();
      wasOpen.current = open;
      return;
    }
    wasOpen.current = true;
    const links = nav.querySelector<HTMLElement>("#pro-nav-links");
    const hidden = backgroundOf(nav, [links, toggle.current]);
    hidden.forEach((el) => el.setAttribute("inert", ""));
    links?.querySelector<HTMLElement>("a, button")?.focus();
    return () => hidden.forEach((el) => el.removeAttribute("inert"));
  }, [open]);
  useMenus();
  const account = demo ? "Mode local · catalogue fictif" : user?.name;
  return (
    <nav
      ref={navRef}
      className={`pro-nav${open ? " menu-open" : ""}${collapsed ? " is-collapsed" : ""}`}
      aria-label="Navigation principale"
    >
      {collapsed ? (
        <button
          type="button"
          className="pro-brand nav-expand"
          aria-label="Ouvrir le menu"
          title="Ouvrir le menu"
          onClick={() => collapse(false)}
        >
          <span className="mk-wordmark">{APP_NAME}</span>
        </button>
      ) : (
        <NavLink
          to="/app"
          end
          className="pro-brand"
          aria-label={`${APP_NAME} : accueil`}
        >
          <span className="mk-wordmark">{APP_NAME}</span>
        </NavLink>
      )}
      {!collapsed && (
        <button
          type="button"
          className="nav-collapse"
          aria-label="Réduire le menu aux icônes"
          title="Réduire le menu aux icônes"
          onClick={() => collapse(true)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="11" rx="2.5" />
            <path d="M6 2.5v11" />
          </svg>
        </button>
      )}
      <div className="pro-nav-links" id="pro-nav-links">
        <NavLink to="/app" end title="Accueil">
          <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5H9.5v-4h-3v4H3a.5.5 0 0 1-.5-.5z" />
          </svg>
          <span className="nav-label">Accueil</span>
        </NavLink>
        <NavLink
          to="/app/devis"
          title={admin ? "Devis" : "Mes devis"}
          className={({ isActive }) =>
            isActive || within("/app/quotes") ? "active" : undefined
          }
        >
          <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 1.5h5.5L12.5 4.5v9.5a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5z" />
            <path d="M9.5 1.5v3h3M5.5 8h5M5.5 10.5h5" />
          </svg>
          <span className="nav-label">{admin ? "Devis" : "Mes devis"}</span>
        </NavLink>
        {admin && (
          <>
            <NavLink to="/app/commandes" title="Commandes">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1.5 4.5 8 1.5l6.5 3v7L8 14.5l-6.5-3z" />
                <path d="M1.5 4.5 8 7.5l6.5-3M8 7.5v7" />
              </svg>
              <span className="nav-label">Commandes</span>
            </NavLink>
            {within("/app/commandes", "/app/a-facturer") && (
              <div className="nav-sub" role="group" aria-label="Commandes">
                <NavLink to="/app/a-facturer">À facturer</NavLink>
              </div>
            )}
          </>
        )}
        {(canQuote || admin) && (
          <NavLink
            to={canQuote ? "/app/catalogue" : "/app/marques"}
            title="Catalogue"
            className={({ isActive }) =>
              isActive || within("/app/catalogue") ? "active" : undefined
            }
          >
            <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="2" width="5" height="5" rx="1" />
              <rect x="9" y="2" width="5" height="5" rx="1" />
              <rect x="2" y="9" width="5" height="5" rx="1" />
              <rect x="9" y="9" width="5" height="5" rx="1" />
            </svg>
            <span className="nav-label">Catalogue</span>
          </NavLink>
        )}
        {user && within("/app/catalogue", "/app/marques", "/app/matieres") && (
          <div className="nav-sub" role="group" aria-label="Catalogue">
            <NavLink to="/app/marques">Marques</NavLink>
            {admin && <NavLink to="/app/matieres">Matières</NavLink>}
          </div>
        )}
        {admin && (
          <>
            <span className="nav-section">Gestion</span>
            <NavLink to="/app/activite" title="Activité">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1.5 8.5h3l2-5 3 9 2-4h3" />
              </svg>
              <span className="nav-label">Activité</span>
            </NavLink>
            <NavLink to="/app/utilisateurs" title="Accès">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="6" cy="5.5" r="2.5" />
                <path d="M1.5 13.5c.3-2.4 2.1-4 4.5-4s4.2 1.6 4.5 4M11 3.2a2.5 2.5 0 0 1 0 4.6M12.5 9.9c1.2.6 1.9 1.9 2 3.6" />
              </svg>
              <span className="nav-label">Accès</span>
            </NavLink>
            <NavLink to="/app/parrainage" title="Parrainage">
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <rect x="2" y="6" width="12" height="8" rx="1" />
                <path d="M1.5 4h13v2h-13zM8 4v10M8 4C7 2 5.5 1.5 4.8 2.2 4 3 5 4 8 4zm0 0c1-2 2.5-2.5 3.2-1.8C12 3 11 4 8 4z" />
              </svg>
              <span className="nav-label">Parrainage</span>
            </NavLink>
          </>
        )}
        {user && !admin && (
          <>
            <NavLink
              to="/app/compte"
              title="Mon compte"
              className={() =>
                within("/app/compte", "/app/cabinet") ? "nav-account active" : "nav-account"
              }
            >
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="5.5" r="2.75" />
                <path d="M2.5 14c.4-2.9 2.6-4.75 5.5-4.75s5.1 1.85 5.5 4.75" />
              </svg>
              <span className="nav-label">Mon compte</span>
            </NavLink>
            {within("/app/compte", "/app/cabinet") && (
              <div className="nav-sub" role="group" aria-label="Mon compte">
                <NavLink
                  to="/app/compte"
                  end
                  className={() =>
                    pathname === "/app/compte" && !search.includes("onglet=parrainage")
                      ? "active"
                      : undefined
                  }
                >
                  Activité
                </NavLink>
                <NavLink
                  to="/app/compte?onglet=parrainage"
                  className={() =>
                    search.includes("onglet=parrainage") ? "active" : undefined
                  }
                >
                  Parrainage
                </NavLink>
                <NavLink to="/app/cabinet">Mon bureau</NavLink>
              </div>
            )}
          </>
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
        <AccountMenu
          user={user}
          demo={demo}
          price={
            canQuote ? (
              <PriceViewPicker pro={pro} view={view} next={pathname + search} inline />
            ) : null
          }
        />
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
      if (r.right > window.innerWidth - 8 || r.left < 8)
        pop.classList.add("flip");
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
      <ProNav
        demo={app.demo}
        user={app.user}
        pro={null}
        view="htva"
        canQuote={app.canQuote}
      />
      {body}
    </div>
  );
}
export const headers: HeadersFunction = (args) => boundary.headers(args);
