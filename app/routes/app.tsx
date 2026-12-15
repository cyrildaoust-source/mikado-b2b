import { rawText } from "../domain/form-value";
import { z } from "zod";
import type { LoaderFunctionArgs } from "react-router";
import { skipRevalidateWhenOffline } from "../lib/offline";
import {
  Form,
  redirect,
  Link,
  NavLink,
  Outlet,
  PrefetchPageLinks,
  isRouteErrorResponse,
  useLocation,
  useLoaderData,
  useMatches,
  useNavigation,
  useRouteError,
  useRouteLoaderData,
} from "react-router";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { canCreateQuotes, context } from "../services/context.server";
import {
  presentation,
  priceView,
  proPricing,
} from "../services/pro-price.server";
import { presentationBlocks } from "../domain/pro";
import { FinishChooserHost } from "../components/catalog/FinishChooser";
import { HEARTBEAT_MS } from "../domain/activity";
import { initials } from "../domain/account";
import { APP_NAME } from "../domain/brand";
import { Logo } from "../components/Logo";
import { SHOWROOM_ENABLED } from "../domain/showroom";
import { useT } from "../i18n/react";
import { LIBELLES } from "../i18n/libelles";
import { CommandPalette } from "../components/CommandPalette";
import { useSwipeToClose } from "../components/gestures";

const editorHandle = z.object({ editor: z.boolean().catch(false) }).catch({ editor: false });

/** Constat 59 : pas de relecture du cadre après un envoi coupé par le réseau. */
export const shouldRevalidate = skipRevalidateWhenOffline;

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  // Constat 13 : en présentation, seules les pages sans données d'autres
  // clients ni prix d'achat s'ouvrent ; le reste ramène au catalogue.
  const showing = presentation(request);
  if (showing && presentationBlocks(new URL(request.url).pathname))
    throw redirect("/app/catalogue");
  return {
    presentation: showing,
    demo: c.demo,
    user: c.user,
    canQuote: canCreateQuotes(c),
    pro: await proPricing(request, c),
    view: priceView(request),
    // Suivi d'usage : comptes architecte de l'outil pro seulement.
    track: !c.demo && !!c.user && c.user.role !== "admin",
  };
}
export default function App() {
  const {
    demo,
    user,
    canQuote,
    track,
    presentation,
  } = useLoaderData<typeof loader>();
  useActivity(track);
  // Éditeur (mood board) : la page prend toute la place à côté du menu.
  const editor = useMatches().some((m) => editorHandle.parse(m.handle).editor);
  return (
    <div className={editor ? "pro-app pro-app-editor" : "pro-app"}>
      {presentation ? (
        <PresentationBar />
      ) : (
        <ProNav
          demo={demo}
          user={user}
          canQuote={canQuote}
        />
      )}
      <Outlet />
      <FinishChooserHost />
    </div>
  );
}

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
        <button>{t("Quitter la présentation")}</button>
      </Form>
    </header>
  );
}

let lastSignal = { key: "", at: 0 };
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

function AccountMenu({
  user,
  demo,
  account,
  active,
  onOpen,
}: {
  user: NavUser;
  demo: boolean;
  account: boolean;
  active: boolean;
  onOpen?: () => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const { pathname, search } = useLocation();
  const { t } = useT();
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname, search]);
  if (!user) return null;
  const identity = (
    <>
      <span className="account-initials" aria-hidden="true">
        {initials(user.name)}
      </span>
      <span className="account-name">{user.name}</span>
    </>
  );
  const cls = `account-link${active ? " active" : ""}`;
  if (demo)
    return (
      <div className="account-menu account-static">
        {account ? (
          <Link to="/app/compte" className={cls} title={`${user.name} · ${t("Mon compte")}`}>
            {identity}
          </Link>
        ) : (
          <span className="account-link" title={user.name}>
            {identity}
          </span>
        )}
      </div>
    );
  return (
    <details ref={menu} className="action-menu account-menu">
      <summary
        className={cls}
        title={user.name}
        onClick={() => {
          if (!menu.current?.open) onOpen?.();
        }}
      >
        {identity}
      </summary>
      <div
        className="account-menu-panel"
        onClick={(e) => {
          // SAFETY: le clic vient d'un élément du menu.
          if ((e.target as Element).closest("a, button") && menu.current)
            menu.current.open = false;
        }}
      >
        <div className="account-menu-links">
          {account && <Link to="/app/compte">{t("Mon compte")}</Link>}
          <SwitchView user={user} />
          <Form method="post" action="/deconnexion">
            <button>{t("Se déconnecter")}</button>
          </Form>
        </div>
      </div>
    </details>
  );
}

type NavUser = { name: string; role: string; team?: number[]; fromAdmin?: true } | null | undefined;

function SwitchView({ user }: { user: NavUser }) {
  const { t } = useT();
  if (!user || (user.role !== "admin" && !user.fromAdmin)) return null;
  return (
    <Form method="post" action="/app/changer-de-vue">
      <button>{user.fromAdmin ? t("Revenir à l'administration") : t("Ouvrir le compte architecte")}</button>
    </Form>
  );
}

function backgroundOf(nav: HTMLElement, keep: (HTMLElement | null)[]) {
  const kept = keep.filter((k): k is HTMLElement => !!k);
  const out: HTMLElement[] = [];
  const walk = (el: HTMLElement) => {
    // SAFETY: les enfants du menu sont des éléments HTML.
    for (const child of Array.from(el.children) as HTMLElement[]) {
      if (kept.includes(child)) continue;
      if (kept.some((k) => child.contains(k))) walk(child);
      else if (!child.classList.contains("pro-nav-scrim")) out.push(child);
    }
  };
  walk(nav);
  for (let el: HTMLElement | null = nav; el && el !== document.body; el = el.parentElement)
    // SAFETY: les voisins du menu sont des éléments HTML.
    for (const sib of Array.from(el.parentElement?.children ?? []) as HTMLElement[])
      if (sib !== el && !(sib instanceof HTMLScriptElement)) out.push(sib);
  return out;
}

let navReady = false;
function NavSub({ children, ...rest }: { children: ReactNode; "aria-label": string }) {
  const [animate, setAnimate] = useState(() => navReady);
  return (
    <div
      className={`nav-sub${animate ? " nav-sub-opening" : ""}`}
      role="group"
      onAnimationEnd={(e) => e.target === e.currentTarget && setAnimate(false)}
      {...rest}
    >
      {children}
    </div>
  );
}

const NO_PREFETCH = /^\/app\/(parrainage|matieres)(\/|\?|$)/;

function useNavPrefetch() {
  const [page, setPage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const aim = (target: EventTarget, delay: number) => {
    const a = target instanceof Element ? target.closest("a[href]") : null;
    const href = a?.getAttribute("href") ?? "";
    if (!href.startsWith("/app") || NO_PREFETCH.test(href)) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPage(href), delay);
  };
  return {
    handlers: {
      onMouseOver: (e: { target: EventTarget }) => aim(e.target, 80),
      onMouseLeave: () => clearTimeout(timer.current),
      onFocus: (e: { target: EventTarget }) => aim(e.target, 80),
      onTouchStart: (e: { target: EventTarget }) => aim(e.target, 0),
    },
    links:
      page && typeof document !== "undefined"
        ? createPortal(<PrefetchPageLinks page={page} />, document.head)
        : null,
  };
}

function ProNav({
  demo,
  user,
  canQuote = true,
}: {
  demo: boolean;
  user: NavUser;
  canQuote?: boolean;
}) {
  const { t: tt } = useT();
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  const { t } = useT();
  const admin = user?.role === "admin";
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
  const moving = useNavigation();
  const going =
    moving.location &&
    moving.location.pathname.startsWith("/app") &&
    (!moving.formMethod || moving.formMethod.toUpperCase() === "GET")
      ? moving.location
      : undefined;
  const here = going ? going.pathname : pathname;
  const within = (...roots: string[]) =>
    roots.some((r) => here === r || here.startsWith(`${r}/`));
  const hereSearch = going ? going.search : search;
  const inPieces =
    here === "/app/catalogue" && new URLSearchParams(hereSearch).get("rayon") === "pieces";
  const inShelf = inPieces;
  const toggle = useRef<HTMLElement>(null);
  useEffect(() => {
    navReady = true;
  }, []);
  useEffect(() => setOpen(false), [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, [open]);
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
  // Tiroir de l'iPad : il se referme en le poussant vers son bord.
  const drawer = useSwipeToClose({
    panel: () => navRef.current?.querySelector<HTMLElement>("#pro-nav-links") ?? null,
    scrim: () => navRef.current?.querySelector<HTMLElement>(".pro-nav-scrim") ?? null,
    onClose: () => setOpen(false),
  });
  const ahead = useNavPrefetch();
  const account = demo ? t("Mode local · catalogue fictif") : user?.name;
  // Pages de la palette ⌘K : celles du menu, selon le compte.
  const palettePages = [
    { label: t("Accueil"), to: "/app", words: "tableau de bord" },
    { label: admin ? t("Devis") : t("Mes devis"), to: "/app/devis" },
    ...(canQuote ? [{ label: t("Carnets"), to: "/app/carnets", words: "notes" }] : []),
    ...(admin
      ? [
          { label: t("Commandes"), to: "/app/commandes" },
          { label: t("À facturer"), to: "/app/a-facturer", words: "factures" },
        ]
      : []),
    ...(canQuote || admin ? [{ label: t("Catalogue"), to: "/app/catalogue", words: "produits" }] : []),
    { label: t("Marques"), to: "/app/marques" },
    ...(canQuote
      ? [
          { label: t("Sélection"), to: "/app/selection", words: "favoris" },
          { label: t("Échantillons"), to: "/app/echantillons" },
        ]
      : []),
    ...(canQuote || admin
      ? [{ label: t("Pièces détachées"), to: "/app/catalogue?rayon=pieces" }]
      : []),
    ...(admin
      ? [
          { label: t("Échantillons"), to: "/app/echantillons" },
          { label: t("Matières"), to: "/app/matieres", words: "tissus" },
          { label: t("Activité"), to: "/app/activite" },
          { label: t("Accès"), to: "/app/utilisateurs", words: "utilisateurs comptes" },
        ]
      : []),
    ...(user ? [{ label: tt("Parrainage"), to: "/app/parrainage" }] : []),
    ...(user && !admin
      ? [
          { label: t("Mon compte"), to: "/app/compte", words: "profil" },
          { label: t("Mon bureau"), to: "/app/cabinet", words: "logo conditions" },
          { label: t("Ma pratique"), to: "/app/pratique" },
        ]
      : []),
  ];
  return (
    <nav
      ref={navRef}
      className={`pro-nav${open ? " menu-open" : ""}${collapsed ? " is-collapsed" : ""}`}
      aria-label={t("Navigation principale")}
      {...ahead.handlers}
    >
      {ahead.links}
      {collapsed ? (
        <button
          type="button"
          className="pro-brand"
          aria-label={`${APP_NAME}, ${t("ouvrir le menu")}`}
          title={t("Ouvrir le menu")}
          onClick={() => collapse(false)}
        >
          <Logo compact />
        </button>
      ) : (
        <NavLink
          to="/app"
          end
          className="pro-brand"
          aria-label={`${APP_NAME} : ${t("accueil")}`}
        >
          <Logo />
        </NavLink>
      )}
      {!collapsed && (
        <button
          type="button"
          className="nav-collapse"
          aria-label={t("Réduire le menu aux icônes")}
          title={t("Réduire le menu aux icônes")}
          onClick={() => collapse(true)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="11" rx="2.5" />
            <path d="M6 2.5v11" />
          </svg>
        </button>
      )}
      <div className="pro-nav-links" id="pro-nav-links" {...(open ? drawer : {})}>
        {user && (
          <CommandPalette
            pages={palettePages}
            canQuote={canQuote}
            collapsed={collapsed}
            icon={
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="7" cy="7" r="4.5" />
                <path d="m10.5 10.5 3.5 3.5" />
              </svg>
            }
          />
        )}
        <NavLink to="/app" end title={t("Accueil")} className={() => (here === "/app" ? "active" : undefined)}>
          <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5H9.5v-4h-3v4H3a.5.5 0 0 1-.5-.5z" />
          </svg>
          <span className="nav-label">{t("Accueil")}</span>
        </NavLink>
        <NavLink
          to="/app/devis"
          title={admin ? t("Devis") : t("Mes devis")}
          className={() => (within("/app/devis", "/app/quotes") ? "active" : undefined)}
        >
          <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 1.5h5.5L12.5 4.5v9.5a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5z" />
            <path d="M9.5 1.5v3h3M5.5 8h5M5.5 10.5h5" />
          </svg>
          <span className="nav-label">{admin ? t("Devis") : t("Mes devis")}</span>
        </NavLink>
        {canQuote && (
          <NavLink
            to="/app/carnets"
            title={t("Carnets")}
            className={() => (within("/app/carnets") ? "active" : undefined)}
          >
            <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 1.5h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-8z" />
              <path d="M3.5 1.5v13M2 4.5h3M2 8h3M2 11.5h3M7 5h3.5" />
            </svg>
            <span className="nav-label">{t("Carnets")}</span>
          </NavLink>
        )}
        {canQuote && SHOWROOM_ENABLED && (
          <NavLink to="/app/showroom" title={t("Showroom")} className={() => (within("/app/showroom") ? "active" : undefined)}>
            <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 9V6.5a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 13 6.5V9M1.5 9.5a1.25 1.25 0 0 1 2.5 0V11h8V9.5a1.25 1.25 0 0 1 2.5 0V12.5h-13zM3 12.5V14M13 12.5V14" />
            </svg>
            <span className="nav-label">{t("Showroom")}</span>
          </NavLink>
        )}
        {admin && (
          <>
            <NavLink
              to="/app/commandes"
              title={t("Commandes")}
              className={() =>
                within("/app/commandes")
                  ? "active"
                  : within("/app/a-facturer")
                    ? "parent-active"
                    : undefined
              }
            >
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1.5 4.5 8 1.5l6.5 3v7L8 14.5l-6.5-3z" />
                <path d="M1.5 4.5 8 7.5l6.5-3M8 7.5v7" />
              </svg>
              <span className="nav-label">{t("Commandes")}</span>
            </NavLink>
            {within("/app/commandes", "/app/a-facturer") && (
              <NavSub aria-label={t("Commandes")}>
                <NavLink to="/app/a-facturer" className={() => (within("/app/a-facturer") ? "active" : undefined)}>{t("À facturer")}</NavLink>
              </NavSub>
            )}
          </>
        )}
        {(canQuote || admin) && (
          <NavLink
            to="/app/catalogue"
            title={t("Catalogue")}
            className={() =>
              within("/app/catalogue") && !inShelf
                ? "active"
                : inShelf || within("/app/marques", "/app/matieres", "/app/selection") || (!admin && within("/app/echantillons"))
                  ? "parent-active"
                  : undefined
            }
          >
            <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="2" width="5" height="5" rx="1" />
              <rect x="9" y="2" width="5" height="5" rx="1" />
              <rect x="2" y="9" width="5" height="5" rx="1" />
              <rect x="9" y="9" width="5" height="5" rx="1" />
            </svg>
            <span className="nav-label">{t("Catalogue")}</span>
          </NavLink>
        )}
        {user && (within("/app/catalogue", "/app/marques", "/app/matieres", "/app/selection") || (!admin && within("/app/echantillons"))) && (
          <NavSub aria-label={t("Catalogue")}>
            <NavLink to="/app/marques" className={() => (within("/app/marques") ? "active" : undefined)}>{t("Marques")}</NavLink>
            {canQuote && <NavLink to="/app/selection" className={() => (within("/app/selection") ? "active" : undefined)}>{t("Sélection")}</NavLink>}
            {canQuote && <NavLink to="/app/echantillons" className={() => (within("/app/echantillons") ? "active" : undefined)}>{t("Échantillons")}</NavLink>}
            {admin && <NavLink to="/app/matieres" className={() => (within("/app/matieres") ? "active" : undefined)}>{t("Matières")}</NavLink>}
            {(canQuote || admin) && <NavLink to="/app/catalogue?rayon=pieces" className={() => (inPieces ? "active" : undefined)}>{t("Pièces détachées")}</NavLink>}
          </NavSub>
        )}
        {user && <NavLink to="/app/demandes" title={t("Demandes")} className={() => (within("/app/demandes") ? "active" : undefined)}><svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3.5h12v7H6l-3 2.5v-2.5H2z" /></svg><span className="nav-label">{t("Demandes")}</span></NavLink>}
        {admin && (
          <>
            <span className="nav-section">{t("Gestion")}</span>
            <NavLink to="/app/echantillons" title={t("Échantillons")} className={() => (within("/app/echantillons") ? "active" : undefined)}>
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <rect x="2" y="5" width="8" height="9" rx="1" />
                <path d="M5 5V2.5h9V12h-4" />
              </svg>
              <span className="nav-label">{t("Échantillons")}</span>
            </NavLink>
            {SHOWROOM_ENABLED && (
              <NavLink to="/app/showroom" title={t("Visites")} className={() => (within("/app/showroom") ? "active" : undefined)}>
                <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3 9V6.5a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 13 6.5V9M1.5 9.5a1.25 1.25 0 0 1 2.5 0V11h8V9.5a1.25 1.25 0 0 1 2.5 0V12.5h-13zM3 12.5V14M13 12.5V14" />
                </svg>
                <span className="nav-label">{t("Visites")}</span>
              </NavLink>
            )}
            <NavLink to="/app/activite" title={t("Activité")} className={() => (within("/app/activite") ? "active" : undefined)}>
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1.5 8.5h3l2-5 3 9 2-4h3" />
              </svg>
              <span className="nav-label">{t("Activité")}</span>
            </NavLink>
            <NavLink to="/app/utilisateurs" title={t("Accès")} className={() => (within("/app/utilisateurs") ? "active" : undefined)}>
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="6" cy="5.5" r="2.5" />
                <path d="M1.5 13.5c.3-2.4 2.1-4 4.5-4s4.2 1.6 4.5 4M11 3.2a2.5 2.5 0 0 1 0 4.6M12.5 9.9c1.2.6 1.9 1.9 2 3.6" />
              </svg>
              <span className="nav-label">{t("Accès")}</span>
            </NavLink>
            <NavLink to="/app/parrainage" title={tt("Parrainage")} className={() => (within("/app/parrainage") ? "active" : undefined)}>
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <rect x="2" y="6" width="12" height="8" rx="1" />
                <path d="M1.5 4h13v2h-13zM8 4v10M8 4C7 2 5.5 1.5 4.8 2.2 4 3 5 4 8 4zm0 0c1-2 2.5-2.5 3.2-1.8C12 3 11 4 8 4z" />
              </svg>
              <span className="nav-label">{tt("Parrainage")}</span>
            </NavLink>
            {/* Règles du design : couleurs et boutons de tout l'outil (14/12/2026). */}
            <NavLink to="/mark" title={t("Règles du design")}>
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="6" />
                <path d="M8 2v12M2 8h6" />
              </svg>
              <span className="nav-label">{t("Règles du design")}</span>
            </NavLink>
          </>
        )}
        {user && !admin && (
          <NavLink to="/app/parrainage" title={tt("Parrainage")} className={() => (within("/app/parrainage") ? "active" : undefined)}>
            <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="6" width="12" height="8" rx="1" />
              <path d="M1.5 4h13v2h-13zM8 4v10M8 4C7 2 5.5 1.5 4.8 2.2 4 3 5 4 8 4zm0 0c1-2 2.5-2.5 3.2-1.8C12 3 11 4 8 4z" />
            </svg>
            <span className="nav-label">{tt("Parrainage")}</span>
          </NavLink>
        )}
        {/* Mon compte sur tous les comptes, Mikado Deco compris : la langue,
            les conditions et les mentions légales y sont depuis que l'outil n'a
            plus de pied de page (Cyril, 14/12/2026). */}
        {user && (
          <>
            <NavLink
              to="/app/compte"
              title={t("Mon compte")}
              className={() =>
                within("/app/compte", "/app/cabinet", "/app/pratique") ? "nav-account active" : "nav-account"
              }
            >
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="5.5" r="2.75" />
                <path d="M2.5 14c.4-2.9 2.6-4.75 5.5-4.75s5.1 1.85 5.5 4.75" />
              </svg>
              <span className="nav-label">{t("Mon compte")}</span>
            </NavLink>
            {!admin && within("/app/compte", "/app/cabinet", "/app/pratique") && (
              <NavSub aria-label={t("Mon compte")}>
                <NavLink to="/app/compte" end className={() => (within("/app/compte") ? "active" : undefined)}>
                  {t("Profil")}
                </NavLink>
                <NavLink to="/app/cabinet" className={() => (within("/app/cabinet") ? "active" : undefined)}>{t("Mon bureau")}</NavLink>
                <NavLink to="/app/pratique" className={() => (within("/app/pratique") ? "active" : undefined)}>{t("Ma pratique")}</NavLink>
              </NavSub>
            )}
          </>
        )}
        {open && (
          <div className="pro-nav-account">
            <span className="muted">{account}</span>
            {!demo && <SwitchView user={user} />}
            {!demo && (
              <Form method="post" action="/deconnexion">
                <button>{t("Se déconnecter")}</button>
              </Form>
            )}
          </div>
        )}
      </div>
      <div className="pro-nav-end">
        {canQuote && (
          <Form method="post" action="/app?index" className="pro-new-quote">
            <button aria-label={t(LIBELLES.nouveauDevis)} disabled={creating}>
              <span>
                {t("Nouveau")}<span className="nav-new-suffix"> {t("devis")}</span>
              </span>
            </button>
          </Form>
        )}
        <AccountMenu
          user={user}
          demo={demo}
          account={!!user}
          active={within("/app/compte", "/app/cabinet", "/app/pratique")}
          onOpen={collapsed ? () => collapse(false) : undefined}
        />
        {/* Constat 19 : « Menu » s'ouvre avant le JavaScript (details natif ;
            les règles .menu-open valent aussi pour details[open]). */}
        <details
          className="pro-nav-menu"
          open={open}
          onToggle={(e) => setOpen(e.currentTarget.open)}
        >
          <summary
            ref={toggle}
            className="pro-nav-toggle button"
            aria-controls="pro-nav-links"
          >
            {open ? t(LIBELLES.fermer) : t("Menu")}
          </summary>
        </details>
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
        // SAFETY: un clic du document a toujours un Node pour cible.
        if (!d.contains(e.target as Node)) d.open = false;
      });
    };
    const onToggle = (e: Event) => {
      // SAFETY: l'événement toggle vient du details du menu.
      const d = e.target as HTMLDetailsElement;
      if (!d.open || !d.matches?.(".action-menu, .brand-picker")) return;
      menus().forEach((m) => m !== d && (m.open = false));
      const pop = d.querySelector<HTMLElement>(":scope > div");
      if (!pop) return;
      pop.classList.remove("flip");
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
  return <ErrorPage error={error} />;
}

function ErrorPage({ error }: { error: unknown }) {
  const app = useRouteLoaderData<typeof loader>("routes/app");
  const { t } = useT();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const track = !!app?.track;
  useEffect(() => {
    if (track)
      signal({
        kind: "error",
        path: location.pathname,
        detail: String(status),
      });
  }, [track, status]);
  const detail =
    (isRouteErrorResponse(error) ? rawText(error.data) : null) ??
      "";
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
    <main className="workspace error-page">
      <div className="error-card">
        <p className="error-code">
          {status === 500 ? t("Erreur") : t("Erreur {status}", { status })}
        </p>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="error-actions">
          <a
            className="button primary"
            href="/app/devis"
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
  if (!app) return body;
  return (
    <div className="pro-app">
      <ProNav
        demo={app.demo}
        user={app.user}
        canQuote={app.canQuote}
      />
      {body}
    </div>
  );
}
