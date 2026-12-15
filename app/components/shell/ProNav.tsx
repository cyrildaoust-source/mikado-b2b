/**
 * Coquille de l'outil (relecture du 14/12/2026, défauts 6, 27, 69, 70, 71,
 * 72, 80) : une seule navigation, trois formes.
 *
 * - 1181 px et plus : barre latérale de 220 px, réductible en rail d'icônes
 *   (choix gardé, bouton dans l'en-tête de la barre).
 * - 768 à 1180 px : rail d'icônes de 60 px, libellés en infobulle.
 * - sous 768 px : en-tête d'une ligne (menu, logo, recherche, nouveau devis)
 *   et tiroir pleine hauteur (Sheet) avec toutes les sous-pages.
 *
 * Ordre du DOM = ordre visuel : logo, recherche, nouveau devis, pages, compte.
 * Le pied de la barre porte Réglages (équipe) et le compte : Mon compte, les
 * mentions légales et la déconnexion. L'outil n'a plus de pied de page.
 */
import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Form,
  Link,
  PrefetchPageLinks,
  useLocation,
  useNavigation,
  useSubmit,
} from "react-router";
import { createPortal } from "react-dom";
import {
  ArrowLeftRight,
  ChevronsUpDown,
  Ellipsis,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  User,
} from "lucide-react";
import { Logo } from "../Logo";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "../ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { PaletteButton, openPalette, useModKey } from "../ui/CommandPalette";
import { initials } from "../../domain/account";
import { APP_NAME } from "../../domain/brand";
import { SALES_TERMS_URL } from "../../domain/legal";
import { SHOWROOM_ENABLED } from "../../domain/showroom";
import { useT } from "../../i18n/react";
import { cn } from "~/lib/utils";
import {
  GLOSSAIRE,
  navSections,
  type NavPage,
  type NavSection,
} from "./sections";
import { ICONS } from "./icons";

export type NavUser =
  | {
      name: string;
      email?: string;
      role: string;
      team?: number[];
      fromAdmin?: true;
    }
  | null
  | undefined;

/** Pages jamais chargées d'avance : la première note chaque consultation au
 * journal, la seconde pèse plusieurs mégaoctets. */
const NO_PREFETCH = /^\/app\/(parrainage|matieres)(\/|\?|$)/;

/** La page visée se charge dès que le pointeur s'arrête sur son lien. */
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

/** Rail d'icônes : réduit par choix sur grand écran, imposé de 768 à 1180 px. */
function useRail(collapsed: boolean) {
  const [medium, setMedium] = useState(false);
  useEffect(() => {
    const q = matchMedia("(min-width: 768px) and (max-width: 1180px)");
    const on = () => setMedium(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return collapsed || medium;
}

/** Infobulle à droite de l'icône, seulement dans le rail. */
function RailTip({
  rail,
  label,
  children,
}: {
  rail: boolean;
  label: string;
  children: ReactNode;
}) {
  if (!rail) return <>{children}</>;
  // Sans zone de passage vers l'infobulle : en glissant d'une icône à
  // l'autre, l'infobulle de la suivante s'ouvre toujours (relecture 4,
  // défaut 10 : Devis, Architectes, Catalogue et Réglages restaient muets).
  return (
    <Tooltip disableHoverableContent>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

// min-h-0 : la feuille de l'outil donne 36 px de haut minimum aux boutons ;
// les rubriques du rail (boutons qui ouvrent un menu) et les liens gardent
// tous 32 px, au même pas (relecture 4, défaut 10).
const ITEM =
  "shell-item flex h-8 min-h-0 min-w-0 items-center gap-2 rounded-md px-2 text-sm font-medium text-foreground no-underline outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/60 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
const ITEM_ACTIVE =
  "bg-accent text-primary hover:bg-accent [&_svg]:text-primary";
const SUB =
  "shell-item flex h-8 min-w-0 items-center gap-2 rounded-md px-2 text-sm font-normal text-muted-foreground no-underline outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 [&_svg]:size-4 [&_svg]:shrink-0";
const SUB_ACTIVE = "bg-accent text-primary hover:bg-accent hover:text-primary";

/** Liste des pages, partagée par la barre, le rail et le tiroir. */
function NavTree({
  sections,
  isOn,
  rail,
  allSubs,
}: {
  sections: NavSection[];
  isOn: (p: NavPage) => boolean;
  rail: boolean;
  /** Tiroir : toutes les sous-pages visibles, pas seulement celles de la rubrique ouverte. */
  allSubs: boolean;
}) {
  const { t } = useT();
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {sections.map((s) => {
        const Icon = ICONS[s.icon];
        const subs = s.sub.filter((x) => x.to !== s.to || x.end);
        const self = isOn(s) && !subs.some((x) => x.to !== s.to && isOn(x));
        const inside = isOn(s) || subs.some(isOn);
        const label = t(s.label);
        // Rail : les sous-pages ne s'alignent plus en icônes au même niveau
        // que les rubriques (relecture 2, défaut 38). La rubrique ouvre un
        // menu à droite : la page de la rubrique, puis ses sous-pages.
        if (rail && subs.length > 0)
          return (
            <li key={s.to}>
              <DropdownMenu modal={false}>
                <RailTip rail label={label}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={label}
                      className={cn(
                        ITEM,
                        "w-full cursor-pointer justify-center border-0 bg-transparent px-0",
                        inside && ITEM_ACTIVE,
                      )}
                    >
                      <Icon aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                </RailTip>
                <DropdownMenuContent
                  side="right"
                  align="start"
                  sideOffset={8}
                  className="w-48"
                  aria-label={label}
                >
                  {/* Sans titre : la rubrique est déjà le premier élément
                      (relecture 7, défaut 17). */}
                  {[s, ...subs].map((x) => {
                    const on = x === s ? self : isOn(x);
                    const XIcon = ICONS[x.icon];
                    return (
                      <DropdownMenuItem key={x.to} asChild>
                        <Link
                          to={x.to}
                          aria-current={on ? "page" : undefined}
                          className={cn(on && "text-primary")}
                        >
                          <XIcon
                            aria-hidden="true"
                            className={cn(on && "text-primary")}
                          />
                          {t(x.label)}
                        </Link>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        return (
          <Fragment key={s.to}>
            <li>
              <RailTip rail={rail} label={label}>
                <Link
                  to={s.to}
                  aria-label={rail ? label : undefined}
                  aria-current={self ? "page" : undefined}
                  className={cn(
                    ITEM,
                    rail && "justify-center px-0",
                    self && ITEM_ACTIVE,
                  )}
                >
                  <Icon aria-hidden="true" />
                  <span className="shell-label truncate">{label}</span>
                </Link>
              </RailTip>
            </li>
            {subs.length > 0 && (allSubs || inside) && !rail && (
              <li>
                <ul
                  className="m-0 ml-4 flex list-none flex-col gap-0.5 border-l border-border p-0 pl-2"
                  aria-label={label}
                >
                  {subs.map((x) => {
                    const on =
                      isOn(x) &&
                      (x.to !== s.to || !subs.some((y) => y !== x && isOn(y)));
                    const subLabel = t(x.label);
                    return (
                      <li key={x.to}>
                        <Link
                          to={x.to}
                          aria-current={on ? "page" : undefined}
                          className={cn(SUB, on && SUB_ACTIVE)}
                        >
                          <span className="shell-label truncate">
                            {subLabel}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </li>
            )}
          </Fragment>
        );
      })}
    </ul>
  );
}

/**
 * Pages derrière « Plus » sur le téléphone (relecture 5, défaut 18 ; Mobbin
 * M5 Slack) : seulement celles qui ne sont pas déjà dans la barre d'onglets,
 * à plat, dans l'ordre du menu. Les sous-pages d'une rubrique de la barre
 * (À facturer, Commandes…) y figurent ; la rubrique elle-même non.
 */
export function morePages(sections: NavSection[]): NavPage[] {
  return sections.flatMap((s) => {
    const subs = s.sub.filter((x) => x.to !== s.to);
    return TAB_PAGES.includes(s.to) ? subs : [s, ...subs];
  });
}

function MoreList({
  sections,
  isOn,
}: {
  sections: NavSection[];
  isOn: (p: NavPage) => boolean;
}) {
  const { t } = useT();
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {morePages(sections).map((p) => {
        const Icon = ICONS[p.icon];
        const on = isOn(p);
        return (
          <li key={p.to}>
            <Link
              to={p.to}
              aria-current={on ? "page" : undefined}
              className={cn(ITEM, on && ITEM_ACTIVE)}
            >
              <Icon aria-hidden="true" />
              <span className="shell-label truncate">{t(p.label)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Menu du compte, au pied de la barre (relecture 2, défaut 20 ; relecture 3,
 * défaut 11, Mobbin W7 Fibery / Attio) : l'identité (nom, e-mail, rôle), les
 * actions avec leur icône (Réglages, Mon compte, changement de vue,
 * déconnexion), puis les textes légaux en petit. Pas de choix de langue pour
 * l'équipe Mikado Deco (Cyril) ; les conditions de vente visent l'architecte. */
function AccountMenu({
  user,
  demo,
  rail,
}: {
  user: NonNullable<NavUser>;
  demo: boolean;
  rail: boolean;
}) {
  const { t } = useT();
  const submit = useSubmit();
  const team = user.role === "admin";
  const switchable = !demo && (team || user.fromAdmin);
  const trigger = (
    <Button
      variant="ghost"
      className={cn(
        // Nom entier, sur deux lignes au besoin (Cyril, 10/12/2026 : un nom
        // se lit en entier).
        "h-auto min-h-10 w-full justify-start gap-2 px-2 py-1.5 font-medium whitespace-normal",
        rail && "h-8 min-h-0 justify-center px-0 py-0",
      )}
      aria-label={rail ? `${user.name} · ${t("Mon compte")}` : undefined}
    >
      <Avatar name={user.name} />
      <span className="shell-label min-w-0 flex-1 text-left leading-snug break-words">
        {user.name}
      </span>
      <ChevronsUpDown
        aria-hidden="true"
        className="shell-label text-muted-foreground"
      />
    </Button>
  );
  return (
    <DropdownMenu modal={false}>
      <RailTip rail={rail} label={user.name}>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      </RailTip>
      <DropdownMenuContent
        side={rail ? "right" : "top"}
        align={rail ? "end" : "start"}
        className="w-64"
      >
        <DropdownMenuLabel className="flex items-center gap-2 py-2 font-normal">
          <Avatar name={user.name} size="lg" />
          <span className="grid min-w-0 flex-1 leading-tight">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 font-medium break-words">{user.name}</span>
              {team && (
                <Badge variant="secondary" className="shrink-0">
                  {t("Admin")}
                </Badge>
              )}
            </span>
            {user.email && (
              <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {user.email}
              </span>
            )}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* Réglages vit dans la barre latérale, juste au-dessus : le menu du
            compte ne le répète pas (relecture 5, défaut 22). */}
        {(!team || switchable) && (
          <>
            <DropdownMenuGroup>
              {!team && (
                <DropdownMenuItem asChild>
                  <Link to="/app/compte">
                    <User aria-hidden="true" />
                    {t("Mon compte")}
                  </Link>
                </DropdownMenuItem>
              )}
              {switchable && (
                <DropdownMenuItem
                  onSelect={() =>
                    submit(null, { method: "post", action: "/app/changer-de-vue" })
                  }
                >
                  <ArrowLeftRight aria-hidden="true" />
                  {user.fromAdmin
                    ? t("Revenir à l'administration")
                    : t("Ouvrir le compte architecte")}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem
          onSelect={() =>
            submit(null, { method: "post", action: "/deconnexion" })
          }
        >
          <LogOut aria-hidden="true" />
          {t("Se déconnecter")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Textes légaux : en petit, en bas, comme chez Fibery et Attio. */}
        <div className="flex flex-wrap gap-x-3 gap-y-1 px-2 py-1.5 text-xs text-muted-foreground">
          <DropdownMenuItem
            asChild
            className="p-0 text-xs text-muted-foreground focus:bg-transparent focus:underline"
          >
            <a href="/conditions">{t("Conditions d'utilisation")}</a>
          </DropdownMenuItem>
          <DropdownMenuItem
            asChild
            className="p-0 text-xs text-muted-foreground focus:bg-transparent focus:underline"
          >
            <a href="/mentions-legales">{t("Mentions légales")}</a>
          </DropdownMenuItem>
          {!team && (
            <DropdownMenuItem
              asChild
              className="p-0 text-xs text-muted-foreground focus:bg-transparent focus:underline"
            >
              <a href={SALES_TERMS_URL} target="_blank" rel="noreferrer">
                {t("Conditions de vente")}
              </a>
            </DropdownMenuItem>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Pastille aux initiales du compte. */
function Avatar({ name, size = "sm" }: { name: string; size?: "sm" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-primary font-semibold text-primary-foreground",
        size === "lg" ? "size-8 text-sm" : "size-6 text-xs",
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Réglages de l'équipe : une entrée du pied de barre, active sur sa page. */
function SettingsLink({ rail, active }: { rail: boolean; active: boolean }) {
  const { t } = useT();
  const label = t(GLOSSAIRE.reglages);
  return (
    <RailTip rail={rail} label={label}>
      <Link
        to="/app/reglages"
        aria-label={rail ? label : undefined}
        aria-current={active ? "page" : undefined}
        className={cn(
          ITEM,
          "w-full",
          rail && "justify-center px-0",
          active && ITEM_ACTIVE,
        )}
      >
        <Settings aria-hidden="true" />
        <span className="shell-label truncate">{label}</span>
      </Link>
    </RailTip>
  );
}

/** Badge du mode démo : un seul, discret, dans l'en-tête de l'application. */
function DemoBadge({ className }: { className?: string }) {
  const { t } = useT();
  return (
    <Badge
      variant="outline"
      className={cn("text-muted-foreground", className)}
      title={t("Catalogue fictif, rien n'est envoyé")}
    >
      {t("Démo")}
    </Badge>
  );
}

/**
 * Barre d'onglets du téléphone (relecture 4, M5 ; N26, Linear, Slack) :
 * l'équipe passe d'une rubrique à l'autre d'un pouce, sans ouvrir le menu.
 * Quatre rubriques et « Plus », qui ouvre le tiroir de toutes les pages ;
 * « Plus » est l'onglet actif sur une page qui n'est pas dans la barre.
 * Sous 360 px, les icônes seules (le nom reste dit au lecteur d'écran) :
 * « Architectes » n'y tient pas en entier.
 * Masquée sur une fiche de devis ou de produit, qui a sa propre barre basse
 * (coquille.css), comme un écran poussé sur iOS.
 */
export const TAB_PAGES = ["/app", "/app/devis", "/app/utilisateurs", "/app/catalogue"];

function TabBar({
  sections,
  isOn,
  open,
}: {
  sections: NavSection[];
  isOn: (p: NavPage) => boolean;
  open: boolean;
}) {
  const { t } = useT();
  const tabs = TAB_PAGES.map((to) => sections.find((s) => s.to === to)).filter(
    (s): s is NavSection => !!s,
  );
  const inside = (s: NavSection) => isOn(s) || s.sub.some(isOn);
  const elsewhere = !tabs.some(inside);
  const tab =
    "shell-tab flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md border-0 bg-transparent px-0 text-xs font-medium text-muted-foreground no-underline outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 [&_svg]:size-5 [&_svg]:shrink-0";
  const on = "text-primary hover:text-primary";
  return (
    <nav
      className="shell-tabs fixed inset-x-0 bottom-0 z-40 items-stretch border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label={t("Rubriques")}
    >
      {tabs.map((s) => {
        const Icon = ICONS[s.icon];
        const active = inside(s);
        return (
          <Link
            key={s.to}
            to={s.to}
            aria-current={active ? "page" : undefined}
            className={cn(tab, active && on)}
          >
            <Icon aria-hidden="true" />
            <span className="max-[359px]:sr-only">{t(s.label)}</span>
          </Link>
        );
      })}
      <SheetTrigger asChild>
        <button
          type="button"
          className={cn(tab, (elsewhere || open) && on)}
          aria-current={elsewhere && !open ? "page" : undefined}
        >
          <Ellipsis aria-hidden="true" />
          <span className="max-[359px]:sr-only">{t("Plus")}</span>
        </button>
      </SheetTrigger>
    </nav>
  );
}

export function ProNav({
  demo,
  user,
  canQuote = true,
}: {
  demo: boolean;
  user: NavUser;
  canQuote?: boolean;
}) {
  const { t } = useT();
  const mod = useModKey();
  const admin = user?.role === "admin";
  const sections = navSections({ admin, canQuote, showroom: SHOWROOM_ENABLED });
  const [open, setOpen] = useState(false);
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
  const rail = useRail(collapsed);
  const { pathname, search } = useLocation();
  useEffect(() => setOpen(false), [pathname, search]);
  // Dès le clic, la rubrique visée s'ouvre, sans attendre la page. Un envoi
  // de formulaire ne compte pas.
  const moving = useNavigation();
  const going =
    moving.location &&
    moving.location.pathname.startsWith("/app") &&
    (!moving.formMethod || moving.formMethod.toUpperCase() === "GET")
      ? moving.location
      : undefined;
  const here = going ? going.pathname : pathname;
  const params = new URLSearchParams(going ? going.search : search);
  const isOn = (p: NavPage) => {
    if (p.query)
      return here === p.own[0] && params.get(p.query[0]) === p.query[1];
    if (p.end) return here === p.to;
    const own = p.own.some((r) => here === r || here.startsWith(`${r}/`));
    // Catalogue : le rayon des pièces détachées est sa propre sous-page.
    return (
      own &&
      !(p.to === "/app/catalogue" && params.get("rayon") === "pieces" && !admin)
    );
  };
  const settingsOn =
    here === "/app/reglages" || here.startsWith("/app/reglages/");
  const creating =
    moving.state !== "idle" &&
    moving.formMethod === "POST" &&
    !!moving.formAction?.startsWith("/app?index");
  const ahead = useNavPrefetch();
  const newQuote = (wide: boolean) =>
    canQuote && (
      <Form
        method="post"
        action="/app?index"
        className={wide ? "w-full" : undefined}
      >
        <RailTip rail={!wide} label={t("Nouveau devis")}>
          <Button
            className={wide ? "w-full" : undefined}
            size={wide ? "default" : "icon"}
            aria-label={wide ? undefined : t("Nouveau devis")}
            disabled={creating}
          >
            <Plus aria-hidden="true" />
            {wide && t("Nouveau devis")}
          </Button>
        </RailTip>
      </Form>
    );

  // Équipe : barre d'onglets en bas du téléphone, « Plus » ouvre le tiroir ;
  // l'architecte garde le bouton Menu de l'en-tête (relecture 4, M5).
  const tabs = admin && !!user;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {ahead.links}
      {/* Téléphone : en-tête d'une ligne. */}
      <header
        className="shell-top sticky top-0 z-40 flex h-14 items-center gap-1 border-b border-border bg-background px-2 md:hidden"
        {...ahead.handlers}
      >
          {!tabs && (
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="shell-menu"
                aria-label={t("Menu")}
              >
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
          )}
          <SheetContent side="left" className="w-72 gap-0 p-0">
            <SheetHeader className="h-14 flex-row items-center gap-2 border-b border-border px-4 py-0">
              <SheetTitle className="sr-only">{t("Menu")}</SheetTitle>
              <SheetDescription className="sr-only">
                {t("Navigation principale")}
              </SheetDescription>
              <Link
                to="/app"
                className="shell-brand flex items-center no-underline"
                aria-label={`${APP_NAME} : ${t("Accueil")}`}
              >
                <Logo />
              </Link>
              {demo && <DemoBadge />}
            </SheetHeader>
            <nav
              className="flex-1 overflow-y-auto p-2"
              aria-label={t("Navigation principale")}
              {...ahead.handlers}
            >
              {tabs ? (
                <MoreList sections={sections} isOn={isOn} />
              ) : (
                <NavTree sections={sections} isOn={isOn} rail={false} allSubs />
              )}
            </nav>
            {user && (
              <div className="flex flex-col gap-1 border-t border-border p-2">
                {admin && <SettingsLink rail={false} active={settingsOn} />}
                <AccountMenu user={user} demo={demo} rail={false} />
              </div>
            )}
          </SheetContent>
        <Link
          to="/app"
          className="shell-brand flex min-w-0 items-center px-1 no-underline"
          aria-label={`${APP_NAME} : ${t("Accueil")}`}
        >
          <Logo />
        </Link>
        {demo && <DemoBadge className="max-[379px]:hidden" />}
        <div className="ml-auto flex items-center gap-1">
          {user && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Rechercher")}
              onClick={openPalette}
            >
              <Search aria-hidden="true" />
            </Button>
          )}
          {canQuote && (
            <Form method="post" action="/app?index">
              {/* Même hauteur que Menu et Rechercher sur la barre (36 px,
                  relecture 4, défaut 19). */}
              <Button
                aria-label={t("Nouveau devis")}
                disabled={creating}
              >
                <Plus aria-hidden="true" />
                <span className="max-[379px]:sr-only">{t("Nouveau")}</span>
              </Button>
            </Form>
          )}
        </div>
      </header>

      {/* Tablette et ordinateur : barre latérale ou rail d'icônes. */}
      <aside
        className="shell-side fixed inset-y-0 left-0 z-40 hidden w-(--side) flex-col border-r border-border bg-background md:flex"
        data-rail={rail}
        data-collapsed={collapsed}
        aria-label={t("Navigation principale")}
        {...ahead.handlers}
      >
        <div
          className={cn(
            "flex h-14 shrink-0 items-center gap-2",
            rail ? "justify-center px-2" : "px-3",
          )}
        >
          <RailTip
            rail={rail}
            label={demo ? `${APP_NAME} · ${t("Démo")}` : APP_NAME}
          >
            <Link
              to="/app"
              className="shell-brand flex min-w-0 items-center rounded-md no-underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
              aria-label={`${APP_NAME} : ${t("Accueil")}`}
            >
              <Logo compact={rail} />
            </Link>
          </RailTip>
          {demo && !rail && <DemoBadge />}
          {/* Réduire et déplier au même endroit, en haut, avec des libellés
              symétriques (relecture 6, défaut 12). */}
          {!rail && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="ml-auto hidden text-muted-foreground min-[1181px]:inline-flex"
              aria-label={t("Réduire le menu")}
              title={t("Réduire le menu")}
              onClick={() => collapse(true)}
            >
              <PanelLeftClose aria-hidden="true" />
            </Button>
          )}
        </div>
        {collapsed && (
          <div className="hidden shrink-0 justify-center px-2 pb-2 min-[1181px]:flex">
            <RailTip rail label={t("Déplier le menu")}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label={t("Déplier le menu")}
                onClick={() => collapse(false)}
              >
                <PanelLeftOpen aria-hidden="true" />
              </Button>
            </RailTip>
          </div>
        )}
        <div
          className={cn(
            "flex shrink-0 flex-col gap-2 pb-3",
            rail ? "items-center px-2" : "px-3",
          )}
        >
          {user &&
            (rail ? (
              <RailTip rail label={`${t("Rechercher")} (${mod}K)`}>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t("Rechercher")}
                  onClick={openPalette}
                >
                  <Search aria-hidden="true" />
                </Button>
              </RailTip>
            ) : (
              <PaletteButton />
            ))}
          {newQuote(!rail)}
        </div>
        <nav
          className={cn(
            "min-h-0 flex-1 overflow-y-auto",
            rail ? "px-2" : "px-3",
          )}
          aria-label={t("Pages")}
        >
          <NavTree
            sections={sections}
            isOn={isOn}
            rail={rail}
            allSubs={false}
          />
        </nav>
        {/* Même marge que la navigation (px-3, icône à 20 px) : Réglages et le
            compte s'alignent sur les pages (relecture 3, défaut 20). */}
        <div
          className={cn(
            "flex shrink-0 flex-col gap-1 border-t border-border py-2",
            rail ? "items-center px-2" : "px-3",
          )}
        >
          {admin && <SettingsLink rail={rail} active={settingsOn} />}
          {user && <AccountMenu user={user} demo={demo} rail={rail} />}
        </div>
      </aside>
      {tabs && <TabBar sections={sections} isOn={isOn} open={open} />}
    </Sheet>
  );
}
