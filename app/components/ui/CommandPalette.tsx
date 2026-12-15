/**
 * Palette Cmd+K / Ctrl+K (audit, constat 18 ; relecture 2, défauts 1 et 15,
 * Mobbin W8 Devin, Gumloop), pour tout compte connecté : actions, pages du
 * menu, et une recherche par type d'entité (app/routes/app.recherche.tsx) :
 * devis, commandes, architectes, marques, produits et SKU. Un préfixe
 * (« d: », « c: », « a: », « m: », « p: ») limite la recherche à un type.
 *
 * Ancrée en haut (20 vh) : elle ne saute pas quand la liste change. Une
 * ligne par résultat, icône du type, titre (le nom) puis sous-titre (le
 * numéro, le client), entiers ; la liste défile au-delà de 60 vh et revient
 * en haut à chaque frappe. Les groupes se classent par la meilleure
 * correspondance : nom exact, puis début du nom, puis mot du nom, puis
 * contenu (relecture 5, défauts 2, 4 et 17).
 *
 * Montée une fois dans app/routes/app.tsx ; `openPalette()` l'ouvre
 * d'ailleurs (bouton « Rechercher » de la barre).
 */
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useFetcher, useNavigate, useSubmit } from "react-router";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "./command";
import { undoRegistry } from "../../lib/undo";
import { Kbd } from "./kbd";
import { undoLast } from "./undo";
import { useT } from "../../i18n/react";
import { navPages, type IconKey, type NavAccess } from "../shell/sections";
import { ICONS } from "../shell/icons";
import type { MatchReason } from "../../domain/search-fold";
import { bestHits, bestRank, byRank, orderGroups } from "./palette-rank";
import {
  ArrowLeft,
  FileText,
  Package,
  Plus,
  ShoppingBag,
  Tag,
  Undo2,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";

const OPEN_EVENT = "mikado:palette";

export function openPalette() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** « ⌘ » sur Mac, « Ctrl » ailleurs ; « ⌘ » au rendu serveur. */
export function useModKey() {
  const [mod, setMod] = useState("⌘");
  useEffect(() => {
    if (!/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent))
      setMod("Ctrl ");
  }, []);
  return mod;
}

type Page = {
  to: string;
  label: string;
  section?: string;
  keys?: string;
  icon: IconKey;
};

export type PaletteAccess = NavAccess;

/** Raccourcis « G puis lettre » vers les pages les plus ouvertes. */
export const GO_KEYS: Record<string, string> = {
  "/app": "A",
  "/app/devis": "D",
  "/app/a-facturer": "F",
  "/app/commandes": "C",
  "/app/catalogue": "K",
};

/** Pages du menu, dans l'ordre de la barre latérale, chaque sous-page avec
 * sa rubrique (glossaire de components/shell/sections.ts). */
export function palettePages(
  a: PaletteAccess,
  t: (s: string) => string,
): Page[] {
  return navPages(a).map((p) => ({
    to: p.to,
    label: t(p.label),
    section: p.section ? t(p.section) : undefined,
    keys: GO_KEYS[p.to] ? `G ${GO_KEYS[p.to]}` : undefined,
    icon: p.icon,
  }));
}

/** Comparaison sans accents ni casse. */
export function fold(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

type Found = {
  quotes: {
    id: number;
    number: string | null;
    title: string;
    customer: string;
    status: string;
    owner: string | null;
    match: MatchReason | null;
  }[];
  architects: { id: number; name: string; email: string; active: boolean }[];
  brands: string[];
  products: {
    id: string;
    variant: string;
    title: string;
    vendor: string;
    finish: string;
  }[];
  orders: {
    id: number;
    number: string | null;
    title: string;
    delivered: boolean;
    vendors: string[];
  }[];
};

/** Types d'entité de la palette : préfixe tapé, libellé, icône. */
type Scope = {
  prefix: string;
  type: string;
  label: string;
  admin?: boolean;
  icon: LucideIcon;
};
export const SCOPES: Scope[] = [
  { prefix: "d", type: "devis", label: "Devis", icon: FileText },
  {
    prefix: "c",
    type: "commandes",
    label: "Commandes",
    admin: true,
    icon: Package,
  },
  {
    prefix: "a",
    type: "architectes",
    label: "Architectes",
    admin: true,
    icon: Users,
  },
  { prefix: "m", type: "marques", label: "Marques", icon: Tag },
  {
    prefix: "p",
    type: "produits",
    label: "Produits et SKU",
    icon: ShoppingBag,
  },
];

/** « m: hay » → type « marques », terme « hay ». */
export function readScope(query: string, admin: boolean) {
  const m = /^([a-z]):\s*/i.exec(query);
  const scope = m
    ? SCOPES.find((s) => s.prefix === m[1].toLowerCase() && (admin || !s.admin))
    : undefined;
  return scope
    ? { scope, term: query.slice(m![0].length).trim() }
    : { scope: undefined, term: query.trim() };
}

/** Une ligne de la palette : icône, titre et sous-titre entiers, à la ligne
 * au besoin (relecture 5, défaut 2 : un nom se lit en entier). */
function Row({
  icon: Icon,
  title,
  sub,
  keys,
}: {
  icon: LucideIcon;
  title: string;
  sub?: string;
  keys?: string;
}) {
  return (
    <>
      <Icon aria-hidden="true" className="mt-0.5 self-start" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="break-words">{title}</span>
        {sub && (
          <span className="text-xs break-words text-muted-foreground">{sub}</span>
        )}
      </span>
      {keys && <CommandShortcut className="self-start">{keys}</CommandShortcut>}
    </>
  );
}

export function CommandPalette(access: PaletteAccess) {
  const { t } = useT();
  const mod = useModKey();
  const navigate = useNavigate();
  const submit = useSubmit();
  const search = useFetcher<Found>({ key: "palette" });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const canUndo = useSyncExternalStore(
    undoRegistry.subscribe,
    () => undoRegistry.size() > 0,
    () => false,
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === "k" &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    // Hors d'un champ : N crée un devis, G puis une lettre ouvre une page.
    let g = 0;
    const onGo = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (
        el?.closest(
          "input, textarea, select, [contenteditable=''], [contenteditable='true'], [role=dialog], [role=menu]",
        )
      )
        return;
      const k = e.key.toUpperCase();
      if (g && Date.now() - g < 1200) {
        g = 0;
        const to = Object.keys(GO_KEYS).find((p) => GO_KEYS[p] === k);
        if (to && pagesRef.current.some((p) => p.to === to)) {
          e.preventDefault();
          navigate(to);
        }
        return;
      }
      if (k === "G") g = Date.now();
      else if (k === "N" && accessRef.current.canQuote) {
        e.preventDefault();
        void submit(null, { method: "post", action: "/app?index" });
      }
    };
    const onOpen = () => setOpen(true);
    document.addEventListener("keydown", onKey);
    document.addEventListener("keydown", onGo);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keydown", onGo);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  // Entités : lues au serveur après une courte pause de frappe.
  const { scope, term } = readScope(query, access.admin);
  useEffect(() => {
    if (!open || !term) return;
    const id = setTimeout(
      () =>
        search.load(
          `/app/recherche?q=${encodeURIComponent(term)}${scope ? `&type=${scope.type}` : ""}`,
        ),
      150,
    );
    return () => clearTimeout(id);
    // search.load change à chaque rendu : seule la saisie relance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, open, scope?.type]);

  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };
  // Relecture 4, W8 (Vapi) : un devis trouvé par une de ses lignes dit
  // laquelle en tête du sous-titre (« Verpan · 3 lignes »).
  const matchText = (m: MatchReason | null) =>
    !m
      ? null
      : "vendor" in m
        ? m.lines > 1
          ? t("{v1} · {n} lignes", { v1: m.vendor, n: m.lines })
          : m.vendor
        : "sku" in m
          ? t("Réf. {sku}", { sku: m.sku })
          : `« ${m.name} »`;
  // Relecture 8, défaut 15 : un sous-titre court, le n° puis le seul champ
  // utile (la ligne trouvée, l'architecte cherché, sinon le client), comme
  // les palettes de référence (Vapi, Devin).
  const quoteSub = (q: Found["quotes"][number]) => {
    const hit = matchText(q.match);
    if (hit) return [q.number, hit].join(" · ");
    const s = fold(term.trim());
    const byOwner =
      !!s && !!q.owner && fold(q.owner).includes(s) && ![q.title, q.customer, q.number].some((v) => fold(v ?? "").includes(s));
    return [q.number, byOwner ? q.owner : q.customer].filter(Boolean).join(" · ");
  };
  const pages = useMemo(
    () => palettePages(access, t),
    [access.admin, access.canQuote, access.showroom, t],
  );
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const accessRef = useRef(access);
  accessRef.current = access;
  const matches = (label: string) => !term || fold(label).includes(fold(term));
  const shownPages = scope
    ? []
    : pages.filter(
        (p) => matches(p.label) || (!!p.section && matches(p.section)),
      );
  const actions = [
    access.canQuote && {
      id: "new",
      label: t("Nouveau devis"),
      keys: "N",
      icon: Plus,
      run: () => {
        setOpen(false);
        void submit(null, { method: "post", action: "/app?index" });
      },
    },
    access.admin && {
      id: "invite",
      label: t("Inviter un architecte"),
      icon: UserPlus,
      run: () => go("/app/utilisateurs?inviter=1"),
    },
    canUndo && {
      id: "undo",
      label: t("Annuler la dernière action"),
      keys: `${mod}Z`,
      icon: Undo2,
      run: () => {
        setOpen(false);
        undoLast();
      },
    },
  ].filter(
    (
      a,
    ): a is {
      id: string;
      label: string;
      keys?: string;
      icon: LucideIcon;
      run: () => void;
    } => Boolean(a) && !scope && matches((a as { label: string }).label),
  );
  const scopes = SCOPES.filter((x) => access.admin || !x.admin);
  const found = term ? search.data : null;
  const quotes = found?.quotes ?? [];
  const architects = found?.architects ?? [];
  const brands = found?.brands ?? [];
  const products = found?.products ?? [];
  const orders = found?.orders ?? [];
  const loading = Boolean(term) && search.state !== "idle";
  // Classement (relecture 5, défaut 17 ; relecture 6, défaut 17) : dans
  // chaque groupe, un début de mot passe avant un milieu de mot, le nom avant
  // les autres champs ; les groupes gardent toujours le même ordre.
  const matched = (m: Found["quotes"][number]["match"]) =>
    !m ? null : "vendor" in m ? m.vendor : "sku" in m ? m.sku : m.name;
  const rankOf = {
    devis: (q: Found["quotes"][number]) =>
      bestRank([q.title, q.customer, q.number], term, [q.owner, matched(q.match)]),
    commandes: (o: Found["orders"][number]) =>
      bestRank([o.title, o.number], term, o.vendors),
    architectes: (a: Found["architects"][number]) =>
      bestRank([a.name], term, [a.email]),
    marques: (b: string) => bestRank([b], term),
    produits: (p: Found["products"][number]) =>
      bestRank([p.title], term, [p.vendor, p.finish]),
  };
  const rankedQuotes = byRank(quotes, rankOf.devis);
  const rankedOrders = byRank(orders, rankOf.commandes);
  const rankedArchitects = byRank(architects, rankOf.architectes);
  const rankedBrands = byRank(brands, rankOf.marques);
  const rankedProducts = byRank(products, rankOf.produits);
  // Meilleur résultat (relecture 7, défaut 1) : une entité nommée par la
  // saisie passe en tête ; les groupes gardent ensuite leur ordre, sans elle.
  const best = term
    ? bestHits([
        ...rankedQuotes.map((q) => ({ key: `devis-${q.id}`, group: "devis", rank: rankOf.devis(q) })),
        ...rankedOrders.map((o) => ({ key: `commande-${o.id}`, group: "commandes", rank: rankOf.commandes(o) })),
        ...rankedArchitects.map((a) => ({ key: `archi-${a.id}`, group: "architectes", rank: rankOf.architectes(a) })),
        ...rankedBrands.map((b) => ({ key: `marque-${b}`, group: "marques", rank: rankOf.marques(b) })),
        ...rankedProducts.map((p) => ({ key: `produit-${p.variant}`, group: "produits", rank: rankOf.produits(p) })),
      ])
    : [];
  const rest = (key: string) => !best.includes(key);
  const groups = [
    { id: "meilleur", keys: best },
    ...orderGroups([
      { id: "devis", keys: rankedQuotes.map((q) => `devis-${q.id}`).filter(rest) },
      { id: "commandes", keys: rankedOrders.map((o) => `commande-${o.id}`).filter(rest) },
      { id: "architectes", keys: rankedArchitects.map((a) => `archi-${a.id}`).filter(rest) },
      { id: "marques", keys: rankedBrands.map((b) => `marque-${b}`).filter(rest) },
      { id: "produits", keys: rankedProducts.map((p) => `produit-${p.variant}`).filter(rest) },
    ]),
  ].filter((g) => g.keys.length > 0);
  const count =
    quotes.length +
    orders.length +
    architects.length +
    brands.length +
    products.length +
    actions.length +
    shownPages.length;
  const order = term
    ? [
        ...groups.flatMap((g) => g.keys),
        ...actions.map((a) => `action-${a.id}`),
        ...shownPages.map((p) => `page-${pages.indexOf(p)}`),
      ]
    : [
        ...actions.map((a) => `action-${a.id}`),
        ...(scope ? [] : scopes.map((x) => `scope-${x.prefix}`)),
        ...shownPages.map((p) => `page-${pages.indexOf(p)}`),
      ];
  const first = order[0] ?? "";
  const [selected, setSelected] = useState("");
  useEffect(() => setSelected(first), [first, open]);
  // Saisie progressive (relecture 5, défaut 4) : à chaque frappe et à chaque
  // réponse, la liste revient en haut ; la première ligne, choisie, est en vue
  // avec son en-tête de groupe.
  const listBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listBox.current?.querySelector<HTMLElement>("[cmdk-list]");
    if (list) list.scrollTop = 0;
  }, [query, found, first]);

  const actionGroup = actions.length > 0 && (
    <CommandGroup heading={t("Actions")}>
      {actions.map((a) => (
        <CommandItem key={a.id} value={`action-${a.id}`} onSelect={a.run}>
          <Row icon={a.icon} title={a.label} keys={a.keys} />
        </CommandItem>
      ))}
    </CommandGroup>
  );
  const pageGroup = shownPages.length > 0 && (
    <CommandGroup heading={t("Navigation")}>
      {shownPages.map((p) => (
        <CommandItem
          key={p.to + p.label}
          value={`page-${pages.indexOf(p)}`}
          onSelect={() => go(p.to)}
        >
          <Row
            icon={ICONS[p.icon]}
            title={p.label}
            sub={p.section}
            keys={p.keys}
          />
        </CommandItem>
      ))}
    </CommandGroup>
  );

  // Une ligne par résultat, rangée ensuite dans « Meilleur résultat » ou
  // dans son groupe.
  const items: Record<string, ReactNode> = {};
  for (const q of rankedQuotes)
    items[`devis-${q.id}`] = (
      <CommandItem key={q.id} value={`devis-${q.id}`} onSelect={() => go(`/app/quotes/${q.id}`)}>
        <Row
          icon={FileText}
          title={q.title || t("Sans titre")}
          sub={quoteSub(q)}
        />
      </CommandItem>
    );
  for (const o of rankedOrders)
    items[`commande-${o.id}`] = (
      <CommandItem
        key={o.id}
        value={`commande-${o.id}`}
        onSelect={() => go(`/app/commandes?projet=${o.id}${o.delivered ? "&vue=livres" : ""}`)}
      >
        <Row
          icon={Package}
          title={o.title || t("Sans titre")}
          sub={[o.number, o.vendors.join(", ")].filter(Boolean).join(" · ")}
        />
      </CommandItem>
    );
  for (const a of rankedArchitects)
    items[`archi-${a.id}`] = (
      <CommandItem key={a.id} value={`archi-${a.id}`} onSelect={() => go(`/app/activite/${a.id}`)}>
        <Row
          icon={Users}
          title={a.name}
          sub={`${a.email}${a.active ? "" : ` · ${t("accès retiré")}`}`}
        />
      </CommandItem>
    );
  for (const b of rankedBrands)
    items[`marque-${b}`] = (
      <CommandItem
        key={b}
        value={`marque-${b}`}
        onSelect={() => go(`/app/catalogue?marque=${encodeURIComponent(b)}`)}
      >
        <Row icon={Tag} title={b} sub={t("Catalogue de la marque")} />
      </CommandItem>
    );
  for (const p of rankedProducts)
    items[`produit-${p.variant}`] = (
      <CommandItem
        key={p.variant}
        value={`produit-${p.variant}`}
        onSelect={() => go(`/app/catalogue/${p.id}?variante=${p.variant}`)}
      >
        <Row
          icon={ShoppingBag}
          title={p.title}
          sub={[p.vendor, p.finish].filter(Boolean).join(" · ")}
        />
      </CommandItem>
    );
  const headings: Record<string, string> = {
    meilleur: t("Meilleur résultat"),
    devis: t("Devis"),
    commandes: t("Commandes"),
    architectes: t("Architectes"),
    marques: t("Marques"),
    produits: t("Produits et SKU"),
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="top-[20vh] translate-y-0 overflow-hidden p-0 data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:max-w-xl max-sm:top-4"
        showCloseButton={false}
      >
        <DialogTitle className="visually-hidden">{t("Rechercher")}</DialogTitle>
        <DialogDescription className="visually-hidden">
          {t("Pages, devis et actions")}
        </DialogDescription>
        <Command
          className="**:data-[slot=command-input-wrapper]:h-12 **:data-[slot=command-input-wrapper]:px-4 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group]]:px-2 [&_[cmdk-item]]:min-h-9 [&_[cmdk-item]]:py-2"
          shouldFilter={false}
          loop
          label={t("Rechercher")}
          value={selected}
          onValueChange={setSelected}
        >
          {/* Champ natif de la palette : sans cadre ni anneau, la loupe dedans. */}
          <CommandInput
            className="h-12 min-h-0 border-0 bg-transparent p-0 shadow-none focus-visible:border-0 focus-visible:shadow-none focus-visible:outline-none focus-visible:ring-0"
            value={query}
            onValueChange={setQuery}
            placeholder={
              scope
                ? t("Chercher dans : {v1}", { v1: t(scope.label) })
                : access.admin
                  ? t("Devis, commande, architecte, marque, SKU…")
                  : t("Devis, marque, produit, page…")
            }
          />
          {scope && (
            <div className="flex items-center gap-2 border-b border-border px-4 py-1.5 text-xs text-muted-foreground">
              <scope.icon aria-hidden="true" className="size-3.5" />
              <span>{t("Dans : {v1}", { v1: t(scope.label) })}</span>
              <button
                type="button"
                className="ml-auto inline-flex items-center gap-1 rounded-sm px-1 text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none"
                onClick={() => setQuery(term)}
              >
                <ArrowLeft aria-hidden="true" className="size-3.5" />
                {t("Tout chercher")}
              </button>
            </div>
          )}
          <div ref={listBox} className="contents">
          <CommandList className="max-h-[60vh] scroll-py-2 pb-1">
            <CommandEmpty>
              {loading
                ? t("Recherche…")
                : term
                  ? t("Aucun résultat")
                  : t("Tapez pour chercher")}
            </CommandEmpty>
            {term ? (
              <>
                {groups.map((g) => (
                  <CommandGroup key={g.id} heading={headings[g.id]}>
                    {g.keys.map((k) => (
                      <Fragment key={k}>{items[k]}</Fragment>
                    ))}
                  </CommandGroup>
                ))}
                {actionGroup}
                {pageGroup}
              </>
            ) : (
              <>
                {actionGroup}
                {!scope && (
                  <CommandGroup heading={t("Chercher dans")}>
                    {scopes.map((x) => (
                      <CommandItem
                        key={x.prefix}
                        value={`scope-${x.prefix}`}
                        onSelect={() => setQuery(`${x.prefix}: `)}
                      >
                        <Row
                          icon={x.icon}
                          title={t(x.label)}
                          keys={`${x.prefix}:`}
                        />
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {pageGroup}
              </>
            )}
          </CommandList>
          </div>
          {/* Filet clair comme les autres séparateurs ; compteur de résultats
              à droite (relecture 3, défaut 14). */}
          <footer className="flex flex-wrap items-center gap-3 border-t border-border px-3 py-2 text-xs text-muted-foreground">
            <span className="pointer-coarse:hidden">
              <CommandShortcut>↑↓</CommandShortcut> {t("choisir")}
            </span>
            <span className="pointer-coarse:hidden">
              <CommandShortcut>↵</CommandShortcut> {t("ouvrir")}
            </span>
            <span className="pointer-coarse:hidden">
              <CommandShortcut>d: c: a: m: p:</CommandShortcut>{" "}
              {t("un seul type")}
            </span>
            <span className="pointer-coarse:hidden">
              <CommandShortcut>{t("Échap")}</CommandShortcut> {t("fermer")}
            </span>
            {/* À 0, l'état vide le dit déjà (relecture 6, défaut 19). */}
            {term && !loading && count > 0 && (
              <span className="ml-auto tabular-nums" role="status">
                {count === 1
                  ? t("1 résultat")
                  : t("{n} résultats", { n: count })}
              </span>
            )}
          </footer>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/** Bouton « Rechercher ⌘K » de la barre latérale. */
export function PaletteButton({ className }: { className?: string }) {
  const { t } = useT();
  const mod = useModKey();
  return (
    <button
      type="button"
      className={[
        "ui-palette-open flex h-9 w-full items-center gap-2 rounded-md border bg-background px-2 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={openPalette}
      aria-keyshortcuts="Meta+K Control+K"
      title={`${t("Rechercher")} (${mod}K)`}
    >
      <svg
        viewBox="0 0 16 16"
        aria-hidden="true"
        className="size-4 shrink-0 fill-none stroke-current"
      >
        <circle cx="7" cy="7" r="4.5" />
        <path d="m10.5 10.5 3.5 3.5" />
      </svg>
      <span className="nav-label">{t("Rechercher")}</span>
      <Kbd className="nav-label ml-auto">{mod}K</Kbd>
    </button>
  );
}
