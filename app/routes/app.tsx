import { ArrowLeft, ChevronDown, Plus, Search, SlidersHorizontal } from "lucide-react";
import type { LoaderFunctionArgs } from "react-router";
import { skipRevalidateWhenOffline } from "../lib/offline";
import {
  Form,
  Link,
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
import { Fragment, lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { canCreateQuotes, canAccessSamples, canTryClient, context } from "../services/context.server";
import { priceView, proPricing } from "../services/pro-price.server";
import { HEARTBEAT_MS } from "../domain/activity";
import { initials } from "../domain/account";
import { APP_NAME, STUDIO_NAME } from "../domain/brand";
import { showSparePartsNav } from "../domain/spare-parts";
import { QuoteDestination, useQuoteDestination } from "../components/catalog/QuoteDestination";
import { catalogueLinks } from "../domain/add-target";
import { jeton } from "../design/jetons";
import { Logo } from "../components/Logo";
import { SHOWROOM_ENABLED } from "../domain/showroom-enabled";
import { useT } from "../i18n/react";
import { openMenus, useMenus } from "../components/useMenus";
import { LIBELLES } from "../i18n/libelles";
import { useCommandPalette, type PalettePage } from "../components/CommandPalette";
import { Button } from "../components/ui/button";

import { adminSection, decodeSections, defaultShortcuts, readShortcuts, shortcutKey, usageKey } from "../domain/admin-navigation";

const AdminShortcuts = lazy(() => import("../components/AdminShortcuts"));
const AccountActions = lazy(() => import("../components/AccountActions"));

/** Constat 59 : pas de relecture du cadre après un envoi coupé par le réseau. */
export const shouldRevalidate = skipRevalidateWhenOffline;

export async function loader({ request }: LoaderFunctionArgs) {
  const c = await context(request);
  return {
    demo: c.demo && !process.env.APP_DEMO_LOGIN,
    navWidth: jeton("--rupture-1180"),
    user: c.user,
    canQuote: canCreateQuotes(c),
    samples: canAccessSamples(c),
    trial: canTryClient(c),
    shortcuts: c.user?.role === "admin" ? readShortcuts(request.headers.get("Cookie") ?? "", c.user.id) : undefined,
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
    samples,
    trial,
    shortcuts,
    track,
    navWidth,
  } = useLoaderData<typeof loader>();
  useActivity(track);
  useMenus(true);
  // Éditeur (mood board) : la page prend toute la place à côté du menu.
  const editor = useMatches().some(
    ({ handle }) => handle !== null && typeof handle === "object" && "editor" in handle && handle.editor === true,
  );
  return (
    <div
      className={`pro-app${editor ? " pro-app-editor" : ""}${user?.role === "admin" ? " is-admin" : ""}`}
      data-espace-pro={user?.role}
    >
      <QuoteDestination key={user?.id}>
        <ProNav key={user?.id} initialShortcuts={shortcuts} demo={demo} user={user} canQuote={canQuote} samples={samples} trial={trial} navWidth={navWidth} />
        <Outlet />
      </QuoteDestination>
    </div>
  );
}

function signal(body: {
  kind: "page" | "beat" | "error";
  path: string;
  detail?: string;
}) {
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
  const reportedPage = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || reportedPage.current === pathname) return;
    reportedPage.current = pathname;
    signal({ kind: "page", path: pathname });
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
  active,
}: {
  user: NavUser;
  demo: boolean;
  active: boolean;
}) {
  const [requested, setRequested] = useState(false);
  const { t } = useT();
  if (!user) return null;
  const name = user.team ? STUDIO_NAME : user.name;
  const identity = (
    <>
      <span className="account-initials" aria-hidden="true">
        {initials(user.name)}
      </span>
      <span className="account-name">{name}</span>
    </>
  );
  const accountLabel = `${initials(user.name)} · ${name} · ${t("Mon compte")}`;
  const cls = `account-link${active ? " active" : ""}`;
  if (demo && user.role === "admin")
    return (
      <div className="account-menu account-static">
        <Link to="/app/compte" className={cls} title={`${name} · ${t("Mon compte")}`}>
          {identity}
        </Link>
      </div>
    );
  const trigger = (
    <Button
      className={cls}
      type="button"
      variant="ghost"
      title={name}
      aria-label={accountLabel}
      aria-haspopup="menu"
      aria-expanded={requested}
      onFocus={() => void import("../components/AccountActions")}
      onPointerEnter={() => void import("../components/AccountActions")}
      onClick={() => setRequested(true)}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setRequested(true);
        }
      }}
    >
      {identity}
    </Button>
  );
  return (
    <div className="account-menu">
      {requested ? (
        <Suspense fallback={trigger}>
          <AccountActions
            demo={demo}
            role={user.role}
            className={cls}
            title={name}
            label={accountLabel}
          >
            {identity}
          </AccountActions>
        </Suspense>
      ) : trigger}
    </div>
  );
}

type NavUser = { id: number; name: string; role: string; team?: number[] } | null | undefined;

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

const NO_PREFETCH = /^\/app\/(admin|a-facturer|activite|statistiques|commandes|utilisateurs|parrainage|matieres)(\/|\?|$)/;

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

type NavItem = PalettePage & {
  icon: ReactNode;
  children?: PalettePage[];
};

function ProNav({
  demo,
  user,
  canQuote: quoteAllowed = true,
  samples = false,
  trial = false,
  initialShortcuts = defaultShortcuts,
  navWidth,
}: {
  demo: boolean;
  user: NavUser;
  canQuote?: boolean;
  samples?: boolean;
  trial?: boolean;
  initialShortcuts?: string[];
  navWidth: string;
}) {
  const [open, setOpen] = useState(false);
  const { pathname, search, key: locationKey } = useLocation();
  const { t } = useT();
  const admin = user?.role === "admin";
  const canQuote = quoteAllowed && !admin;
  const [shortcuts, setShortcuts] = useState(initialShortcuts);
  const [editing, setEditing] = useState(false);
  const [usage, setUsage] = useState<string[]>([]);
  const section = admin ? adminSection(pathname, search) : null;
  const lastSection = useRef<string | null>(null);
  useEffect(() => {
    if (!admin || lastSection.current === section) return;
    lastSection.current = section;
    if (!section) return;
    try {
      const key = usageKey(user.id);
      const opens = decodeSections(localStorage.getItem(key) ?? "");
      localStorage.setItem(key, [...opens.slice(-99), section].join(","));
    } catch { /* Le choix manuel reste disponible en navigation privée. */ }
  }, [admin, user?.id, section]);
  const toggle = useRef<HTMLElement>(null);
  const [MobileMenu, setMobileMenu] = useState<typeof import("../components/NavigationSheet").NavigationSheet | null>(null);
  const mobile = !!MobileMenu;
  const architect = !!user && !admin;
  // Le bureau et la pratique d’un tiers font partie de la gestion des accès.
  const settings = !!user && (/^\/app\/compte(?:\/|$)/.test(pathname) ||
    (architect && /^\/app\/(cabinet|pratique)(?:\/|$)/.test(pathname)));
  const previous = useRef({ url: admin ? "/app/admin" : "/app", title: "" });
  const selected = useQuoteDestination();
  const withQuote = catalogueLinks(selected);
  useEffect(() => {
    if (settings) return;
    const title = document.title.split(" · ")[0].trim();
    previous.current = {
      url: pathname + search,
      title: title === APP_NAME || title.length > 55 ? "" : title,
    };
  }, [pathname, search, settings]);
  const destination = (to: string) =>
    architect && /^\/app\/(catalogue|marques|echantillons)(?:[/?]|$)/.test(to) ? withQuote(to) : to;
  const remember = (next: boolean) => {
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = `mikado-menu=${next ? "icones" : "ouvert"}; path=/; max-age=31536000; samesite=lax${secure}`;
  };
  useEffect(() => {
    navReady = true;
    const media = window.matchMedia(`(max-width: ${navWidth})`);
    let active = true;
    // Ancien réglage gardé dans le navigateur : repris une fois, en témoin.
    try {
      const old = localStorage.getItem("mikado-menu");
      // Le serveur en tiendra compte dès la prochaine ouverture, sans
      // modifier la largeur de la page que l'on vient de peindre.
      if (old && !document.cookie.includes("mikado-menu=")) remember(old === "icones");
      if (document.cookie.includes("mikado-menu=")) localStorage.removeItem("mikado-menu");
    } catch {}
    const update = () => {
      if (!media.matches) {
        setOpen(false);
        setMobileMenu(null);
        return;
      }
      // Hors ligne, laisser le menu natif actif. Une erreur de chargement
      // du module peut rester en cache après le retour du réseau.
      if (!navigator.onLine) return;
      void import("../components/NavigationSheet").then(({ NavigationSheet }) => {
        if (!active || !media.matches) return;
        if (toggle.current?.closest("details")?.open) setOpen(true);
        setMobileMenu(() => NavigationSheet);
      }).catch(() => undefined);
    };
    update();
    media.addEventListener("change", update);
    window.addEventListener("online", update);
    return () => {
      active = false;
      media.removeEventListener("change", update);
      window.removeEventListener("online", update);
    };
  }, [navWidth]);
  useEffect(() => setOpen(false), [locationKey, admin]);
  useEffect(() => {
    if (open) openMenus().forEach((menu) => (menu.open = false));
  }, [open]);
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
  const showParts = showSparePartsNav(user);
  const inPieces =
    showParts && here === "/app/catalogue" && new URLSearchParams(hereSearch).get("rayon") === "pieces";
  const creating =
    moving.state !== "idle" &&
    moving.formMethod === "POST" &&
    !!moving.formAction?.startsWith("/app?index");
  const ahead = useNavPrefetch();
  // Le menu et la recherche ⌘K partagent les mêmes destinations et les mêmes droits.
  const projects = {
    to: "/app/devis",
    label: t("Projets et devis"),
    words: "projets",
    icon: (
      <>
        <path d="M4 1.5h5.5L12.5 4.5v9.5a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5z" />
        <path d="M9.5 1.5v3h3M5.5 8h5M5.5 10.5h5" />
      </>
    ),
  };
  const items: NavItem[] = admin ? [] : [
    {
      to: "/app",
      label: t("Accueil"),
      words: "tableau de bord",
      icon: <path d="M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5H9.5v-4h-3v4H3a.5.5 0 0 1-.5-.5z" />,
    },
    projects,
  ];
  if (canQuote)
    items.push({
      to: "/app/carnets",
      label: t("Carnets"),
      words: "notes tableau blanc croquis dessin excalidraw whiteboard",
      icon: (
        <>
          <path d="M3.5 1.5h8a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-8z" />
          <path d="M3.5 1.5v13M2 4.5h3M2 8h3M2 11.5h3M7 5h3.5" />
        </>
      ),
    });
  if (canQuote) {
    const catalogue: PalettePage[] = [{ to: "/app/marques", label: t("Marques") }];
    if (samples) catalogue.push({ to: "/app/echantillons", label: t("Échantillons"), words: "panier sélection finitions magasin" });
    if (showParts) catalogue.push({ to: "/app/catalogue?rayon=pieces", label: t("Pièces détachées") });
    items.push({
      to: "/app/catalogue",
      label: t("Catalogue"),
      words: "produits",
      icon: (
        <>
          <rect x="2" y="2" width="5" height="5" rx="1" />
          <rect x="9" y="2" width="5" height="5" rx="1" />
          <rect x="2" y="9" width="5" height="5" rx="1" />
          <rect x="9" y="9" width="5" height="5" rx="1" />
        </>
      ),
      children: user ? catalogue : [],
    });
  }
  if (architect && canQuote)
    items.push({
      to: "/app/inspirations",
      label: t("Inspirations"),
      icon: <path d="M2 2h12v12H2z M2 11l3-3 3 3 3-4 3 3 M5 5h1v1H5z" />,
    });
  if (architect)
    items.push({
      to: "/app/demandes",
      label: t("Demandes"),
      icon: <path d="M2 3.5h12v7H6l-3 2.5v-2.5H2z" />,
    });
  if (SHOWROOM_ENABLED && (canQuote || admin))
    items.push({
      to: "/app/showroom",
      label: admin ? t("Visites") : t("Showroom"),
      icon: (
        <path d="M3 9V6.5a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 13 6.5V9M1.5 9.5a1.25 1.25 0 0 1 2.5 0V11h8V9.5a1.25 1.25 0 0 1 2.5 0V12.5h-13zM3 12.5V14M13 12.5V14" />
      ),
    });
  const referral = { to: "/app/parrainage", label: t("Parrainage") };
  if (architect)
    items.push({
      ...referral,
      icon: (
        <>
          <rect x="2" y="6" width="12" height="8" rx="1" />
          <path d="M1.5 4h13v2h-13zM8 4v10M8 4C7 2 5.5 1.5 4.8 2.2 4 3 5 4 8 4zm0 0c1-2 2.5-2.5 3.2-1.8C12 3 11 4 8 4z" />
        </>
      ),
    });
  if (admin)
    items.unshift({
      to: "/app/admin",
      label: t("Administration"),
      words: "accueil gestion tableau de bord indicateurs tâches",
      icon: <path d="M2 2h12v12H2zM5 6l1 1 2-2m1 1h2M5 10l1 1 2-2m1 1h2" />,
      children: [
        { to: "/app/utilisateurs", label: t("Accès"), words: "utilisateurs comptes ajouter une personne inviter invitation droits statuts remises" },
        { to: "/app/commandes", label: t("Commandes"), words: "marques fournisseurs réception livraisons livrer expéditions" },
        { to: "/app/a-facturer", label: t("À facturer"), words: "factures signatures" },
        { to: "/app/demandes", label: t("Demandes"), words: "messages réponses" },
        projects,
        { to: "/app?vue=projets", label: t("Synthèse des projets"), words: "tableau de bord" },
        { to: "/app/statistiques", label: t("Statistiques"), words: "ventes commandes produits marques architectes" },
        { to: "/app/activite", label: t("Activité"), words: "architectes visites temps journal" },
        { ...referral, words: "demandes d'accès parrains filleuls relevés" },
        { to: "/app/echantillons", label: t("Échantillons"), words: "préparation retours" },
        { to: "/app/marques", label: t("Marques") },
        { to: "/app/matieres", label: t("Matières"), words: "bibliothèque tissus" },
      ],
    });
  if (trial)
    items.push({
      to: "/essai-client", label: t("Essai client"), words: "tester e-mails devis signature",
      icon: <path d="M1 3h14v10H1zM1 3l7 6 7-6" />,
    });
  if (user)
    items.push({
      to: "/app/compte",
      label: t("Mon compte"),
      words: "profil",
      icon: (
        <>
          <circle cx="8" cy="5.5" r="2.75" />
          <path d="M2.5 14c.4-2.9 2.6-4.75 5.5-4.75s5.1 1.85 5.5 4.75" />
        </>
      ),
      children: admin
        ? []
        : [
            { to: "/app/cabinet", label: t("Mon bureau"), words: "logo conditions" },
            { to: "/app/pratique", label: t("Ma pratique") },
          ],
    });
  const palettePages = items.flatMap((item) => [item, ...(item.children ?? [])]);
  if (admin) palettePages.push({ to: "/mark", label: t("Règles du design"), words: "identité visuelle marque shadcn" });
  const active = ({ to }: PalettePage) => {
    if (to === "/app") return here === to;
    if (to === "/app?vue=projets") return here === "/app" && new URLSearchParams(hereSearch).get("vue") === "projets";
    if (to === "/app/devis") return within(to, "/app/quotes");
    if (to === "/app/utilisateurs") return within(to, "/app/cabinet", "/app/pratique");
    if (to === "/app/catalogue") return within(to) && !inPieces;
    if (to === "/app/catalogue?rayon=pieces") return inPieces;
    return within(to);
  };
  const palette = useCommandPalette({
    enabled: !!user && !settings,
    quote: selected,
    pages: palettePages,
    admin,
    canQuote,
    mobile,
    icon: <Search className="nav-icon" aria-hidden="true" />,
  });
  if (settings) return (
    <div className="account-return">
      <Link to={previous.current.url}>
        <ArrowLeft size={16} aria-hidden="true" />
        {t("Retour")}{previous.current.title && ` · ${previous.current.title}`}
      </Link>
    </div>
  );
  const primary = admin
    ? ["/app/admin", ...shortcuts]
    : ["/app/devis", "/app/catalogue", "/app/inspirations", "/app/marques", "/app/echantillons", "/app/demandes"];
  const link = (entry: PalettePage) => (
    <Link key={entry.to} to={destination(entry.to)}
      aria-current={active(entry) ? "page" : undefined} className={active(entry) ? "active" : undefined}>{entry.label}</Link>
  );
  const primaryLinks = primary.flatMap((path) => palettePages.filter((p) => p.to === path)).map(link);
  const secondary = ({ to }: PalettePage) =>
    !primary.includes(to) && !["/app", "/app/compte", "/app/cabinet", "/app/pratique", "/mark"].includes(to);
  const otherPages = palettePages.filter(secondary);
  const groups = [
    { title: t("Suivi"), paths: ["/app/statistiques", "/app/activite", "/app?vue=projets"] },
    { title: t("Catalogue"), paths: ["/app/echantillons", "/app/marques", "/app/matieres"] },
  ];
  const adminGroups = [...groups, {
    title: t("Gestion"),
    paths: otherPages.filter((p) => !groups.some((g) => g.paths.includes(p.to))).map((p) => p.to),
  }].map(({ title, paths }) => {
    const pages = paths.flatMap((to) => otherPages.filter((p) => p.to === to));
    return pages.length > 0 && (
      <div key={title} role="group" aria-label={title} className="nav-sub">
        <span className="menu-heading">{title}</span>
        {pages.map(link)}
      </div>
    );
  });
  const customize = admin && (
    <Button type="button" variant="ghost" className="min-h-touch w-full justify-start text-primary"
      onClick={(event) => {
        event.currentTarget.closest("details")?.removeAttribute("open");
        setOpen(false);
        try { setUsage(decodeSections(localStorage.getItem(usageKey(user.id)) ?? "")); }
        catch { setUsage([]); }
        setEditing(true);
      }}>
      <SlidersHorizontal aria-hidden />{t("Personnaliser le menu")}
    </Button>
  );
  const links = (
    <div
      className="pro-nav-links"
      id="pro-nav-links"
      data-compact={mobile ? "" : undefined}
      onClick={(e) => {
        // Ctrl, Cmd ou Maj + clic : la page ne change pas, le tiroir reste.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
        const a = e.target instanceof Element && e.target.closest("a[href]");
        if (open && a && a.getAttribute("target") !== "_blank") setOpen(false);
      }}
    >
      {mobile && palette.trigger}
      {admin ? (
        <>
          {primaryLinks}
          {adminGroups}
          {customize}
        </>
      ) : items.map((item) => {
        const { to, label, icon, children = [] } = item;
        if (item.to === "/app/compte") return null;
        const current = active(item);
        const parent = children.some(active);
        const state = current ? "active" : parent ? "parent-active" : "";
        return (
          <Fragment key={to}>
            <Link
              to={destination(to)}
              title={label}
              aria-label={label}
              aria-current={current ? "page" : undefined}
              className={state}
            >
              <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">{icon}</svg>
              <span className="nav-label">{label}</span>
            </Link>
            {children.length > 0 && (
              <NavSub aria-label={label}>
                {children.map((page) => (
                  <Link
                    key={page.to}
                    to={destination(page.to)}
                    aria-current={active(page) ? "page" : undefined}
                    className={active(page) ? "active" : undefined}
                  >
                    {page.label}
                  </Link>
                ))}
              </NavSub>
            )}
          </Fragment>
        );
      })}
    </div>
  );
  return (
    <nav className="architect-nav" aria-label={t("Navigation principale")} {...ahead.handlers}>
      {ahead.links}
      {admin && (
        <Button
          type="button"
          className="absolute z-10 transition-none not-focus:sr-only"
          onClick={() => {
            const main = document.querySelector("main");
            if (!main) return;
            main.tabIndex = -1;
            main.focus({ preventScroll: true });
            main.scrollIntoView({ block: "start" });
          }}
        >
          {t("Aller au contenu")}
        </Button>
      )}
      <Link to={admin ? "/app/admin" : "/app"} className="architect-logo" aria-label={`${APP_NAME}, ${admin ? t("Administration") : t("accueil")}`}>
        <Logo />
      </Link>
      <div className="architect-pages">
        {primaryLinks}
        <details className="action-menu" key={`secondary-${locationKey}`}>
          <summary className={otherPages.some(active) ? "active" : undefined}>
            {admin ? t("Rubriques") : t("Plus")} <ChevronDown size={14} aria-hidden="true" />
          </summary>
          {admin ? (
            <div className="admin-sections">
              {adminGroups}
              {customize}
            </div>
          ) : <div>{otherPages.map(link)}</div>}
        </details>
      </div>
      {palette.trigger}
      {palette.dialog}
      {admin && editing && (
        <Suspense fallback={null}>
          <AdminShortcuts pages={palettePages} selected={shortcuts} usage={usage} onClose={() => setEditing(false)}
            onSave={(paths) => {
              document.cookie = `${shortcutKey(user.id)}=${encodeURIComponent(paths.join(","))}; Path=/app; Max-Age=31536000; SameSite=Lax`;
              setShortcuts(paths);
              setEditing(false);
            }} />
        </Suspense>
      )}
      {canQuote && (
        <Form method="post" action="/app?index">
          <Button type="submit" variant="secondary" aria-label={t(LIBELLES.nouveauDevis)} title={t(LIBELLES.nouveauDevis)} disabled={creating}>
            <Plus size={16} aria-hidden="true" /><span>{t(LIBELLES.nouveauDevis)}</span>
          </Button>
        </Form>
      )}
      <AccountMenu key={locationKey} user={user} demo={demo} active={false} />
      {MobileMenu ? (
        <MobileMenu open={open} setOpen={setOpen}
          trigger={<Button type="button" variant="secondary" className="pro-nav-toggle">{t("Menu")}</Button>}>
          {links}
        </MobileMenu>
      ) : (
        <details className="architect-small" key={`small-${locationKey}`}>
          <summary ref={toggle} className="pro-nav-toggle">{t("Menu")}</summary>
          {links}
        </details>
      )}
    </nav>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  return <ErrorPage error={error} />;
}

function ErrorPage({ error }: { error: unknown }) {
  const app = useRouteLoaderData<typeof loader>("routes/app");
  useMenus(!!app);
  const { t } = useT();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const track = !!app?.track;
  const reportedStatus = useRef<number | null>(null);
  useEffect(() => {
    if (!track || reportedStatus.current === status) return;
    reportedStatus.current = status;
    signal({
      kind: "error",
      path: location.pathname,
      detail: String(status),
    });
  }, [track, status]);
  const detail = isRouteErrorResponse(error) && typeof error.data === "string" ? error.data : "";
  const title =
    status === 404
      ? t("Page introuvable")
      : status === 403 || status === 401
        ? t("Accès réservé")
        : t("Une erreur est survenue");
  const text =
    status === 404
      ? detail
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
    <div className="pro-app" data-espace-pro={app.user?.role}>
      <ProNav
        demo={app.demo}
        user={app.user}
        canQuote={app.canQuote}
        samples={app.samples}
        trial={app.trial}
        initialShortcuts={app.shortcuts}
        navWidth={app.navWidth}
      />
      {body}
    </div>
  );
}
