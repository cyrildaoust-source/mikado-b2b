/**
 * Onglets-vues avec compteur et filtres en pastilles (audit du 14/12/2026,
 * constat 6 ; relecture du 15/12/2026, défauts 3, 36 à 39). Tout vit dans
 * l'adresse : le serveur filtre, un lien partagé rouvre la même liste.
 *
 * Onglets : composant Tabs de shadcn ; les vues rares derrière « Plus de vues ▾ »
 * (menu), la vue rare choisie s'ajoute aux onglets. Filtres : un Popover à la
 * fois (Échap, clic extérieur, focus rendu au déclencheur) ; une liste
 * cherchable s'applique au choix ; les filtres posés deviennent des pastilles
 * « Architecte : X × », avec « Tout effacer » (Mobbin W2 PayPal, Stripe).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Form, Link, useLocation, useNavigate } from "react-router";
import { CheckIcon, ChevronDownIcon, PlusIcon, XIcon } from "lucide-react";
import { useT } from "../../i18n/react";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "~/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

export type ViewTab = { key: string; label: string; count?: number };

/** Adresse courante avec des paramètres changés ; la pagination repart de 1. */
function useHref() {
  const { pathname, search } = useLocation();
  return (changes: Record<string, string | null>) => {
    const p = new URLSearchParams(search);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") p.delete(k);
      else p.set(k, v);
    }
    p.delete("page");
    const q = p.toString();
    return q ? `${pathname}?${q}` : pathname;
  };
}

/**
 * Rangée d'onglets qui défile de côté (relecture 2, défaut 19 ; M6 Hims) :
 * le bord coupé s'estompe en dégradé, et l'onglet actif est ramené dans la vue.
 */
function useFadeScroll(current: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () =>
      setEdges({
        start: el.scrollLeft > 1,
        end: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
      });
    const active = el.querySelector<HTMLElement>('[data-state="active"]');
    if (active) {
      const box = el.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.left < box.left || tab.right > box.right)
        el.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
    }
    read();
    el.addEventListener("scroll", read, { passive: true });
    const size = new ResizeObserver(read);
    size.observe(el);
    return () => {
      el.removeEventListener("scroll", read);
      size.disconnect();
    };
  }, [current]);
  const fade = "2.5rem";
  const mask =
    edges.start || edges.end
      ? `linear-gradient(to right, ${edges.start ? `transparent, black ${fade}` : "black"}, ${edges.end ? `black calc(100% - ${fade}), transparent` : "black"})`
      : undefined;
  return { ref, style: mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined };
}

/** Compteur d'une vue : même dessin dans les onglets et dans le menu. */
function Count({ n, className }: { n?: number; className?: string }) {
  if (n === undefined) return null;
  return (
    <TabCount className={className}>{n}</TabCount>
  );
}

export function ViewTabs({
  tabs,
  more = [],
  current,
  param,
  fallback,
  label,
  children,
}: {
  tabs: ViewTab[];
  /** Vues rares, derrière « Plus de vues ». */
  more?: ViewTab[];
  current: string;
  param: string;
  /** Vue de l'adresse sans paramètre. */
  fallback: string;
  label: string;
  /** Contenu de la vue active. */
  children: ReactNode;
}) {
  const { t } = useT();
  const href = useHref();
  const to = (key: string) => href({ [param]: key === fallback ? null : key });
  const rare = more.find((v) => v.key === current);
  const shown = rare ? [...tabs, rare] : tabs;
  const scroller = useFadeScroll(current);
  // Vues rares : celles qui ont des devis d'abord, celles à 0 grisées en bas
  // du menu, compteur gardé comme dans les onglets (relecture 6, défaut 10).
  const busy = more.filter((v) => v.count !== 0);
  const idle = more.filter((v) => v.count === 0);
  const moreItem = (v: ViewTab, empty: boolean) => (
    <DropdownMenuItem key={v.key} asChild className={empty ? "text-muted-foreground" : undefined}>
      <Link
        to={to(v.key)}
        replace
        preventScrollReset
        aria-current={v.key === current ? "page" : undefined}
      >
        <span className="flex-1">{v.label}</span>
        <Count n={v.count} />
        <CheckIcon
          aria-hidden="true"
          className={v.key === current ? "text-foreground" : "invisible"}
        />
      </Link>
    </DropdownMenuItem>
  );
  return (
    <Tabs value={current} activationMode="manual" className="min-w-0 gap-4">
      <div className="flex min-w-0 items-center gap-2">
        {/* Sur petit écran, la rangée défile de côté plutôt que de passer à la ligne. */}
        <div ref={scroller.ref} style={scroller.style} className="min-w-0 overflow-x-auto [scrollbar-width:none]">
          <TabsList aria-label={label}>
            {shown.map((v) => (
              <TabsTrigger key={v.key} value={v.key} asChild className="flex-none px-3">
                <Link to={to(v.key)} replace preventScrollReset>
                  {v.label}
                  <Count n={v.count} />
                </Link>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {more.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="flex-none text-muted-foreground">
                {t("Plus de vues")}
                <ChevronDownIcon aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-56">
              {busy.map((v) => moreItem(v, false))}
              {busy.length > 0 && idle.length > 0 && <DropdownMenuSeparator />}
              {/* Vues à 0 repliées dans « Vues vides » (relecture 7, défaut 14). */}
              {idle.length > 0 && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="text-muted-foreground">
                    <span className="flex-1">{t("Vues vides")}</span>
                    <Count n={idle.length} />
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="min-w-56">
                    {idle.map((v) => moreItem(v, true))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {shown.map((v) =>
        v.key === current ? (
          // Pas d'arrêt de tabulation sur le panneau : son contenu (recherche,
          // filtres, liens) se tabule déjà (relecture 2, défaut 23).
          <TabsContent key={v.key} value={v.key} tabIndex={-1} className="flex min-w-0 flex-col gap-3 outline-none">
            {children}
          </TabsContent>
        ) : (
          // Panneau vide des autres vues : chaque onglet pointe vers un panneau
          // présent dans la page (aria-controls).
          <TabsContent key={v.key} value={v.key} forceMount hidden />
        ),
      )}
    </Tabs>
  );
}

export type Chip = {
  /** Nom court : « Architecte », « Montant », « Date ». */
  label: string;
  /** Valeur appliquée, lisible ; null si le filtre est libre. */
  value: string | null;
  /** Paramètres de l'adresse que ce filtre pose. */
  params: string[];
  /** Liste cherchable : le choix s'applique tout de suite (premier paramètre).
   * `group` : intertitre de la liste ; `hint` : nombre à droite ; `keywords` :
   * mots trouvés par la recherche en plus du libellé. */
  options?: { value: string; label: string; group?: string; hint?: string | number; keywords?: string }[];
  /** Choix multiples (Catalogue : plusieurs marques) : chaque choix coche ou
   * décoche, la liste reste ouverte. */
  multiple?: boolean;
  /** Pastille sans liste (« En stock ») : un clic pose ou retire `1`. */
  toggle?: boolean;
  /** Paramètres remis à zéro quand ce filtre change (les catégories d'une
   * marque, par exemple). */
  clears?: string[];
  /** Texte du champ de recherche de la liste. */
  searchLabel?: string;
  /** Champs du filtre, envoyés en GET avec le reste de l'adresse. */
  fields?: ReactNode;
};

const chipRound = "h-8 rounded-full";

export function FilterChips({ chips, children }: { chips: Chip[]; children?: ReactNode }) {
  const { t } = useT();
  const href = useHref();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const current = new URLSearchParams(search);
  // Un seul filtre ouvert à la fois.
  const [open, setOpen] = useState<string | null>(null);
  const applied = chips.filter((c) => c.value);
  const go = (to: string) => navigate(to, { replace: true, preventScrollReset: true });
  /** Adresse avec la valeur cochée ou décochée d'un filtre à choix multiples. */
  const multiHref = (c: Chip, value: string | null) => {
    const p = new URLSearchParams(search);
    const name = c.params[0];
    const now = p.getAll(name);
    const next = value === null ? [] : now.includes(value) ? now.filter((v) => v !== value) : [...now, value];
    p.delete(name);
    next.forEach((v) => p.append(name, v));
    for (const k of [...(c.clears ?? []), "page", "apres"]) p.delete(k);
    const q = p.toString();
    return q ? `${pathname}?${q}` : pathname;
  };
  const clear = (c: Chip) =>
    c.multiple || c.toggle
      ? multiHref(c, null)
      : href(Object.fromEntries(c.params.map((k) => [k, null])));

  const panel = (c: Chip) => {
    if (c.options) {
      const picked = c.multiple ? current.getAll(c.params[0]) : [current.get(c.params[0])];
      const groups = [...new Set(c.options.map((o) => o.group ?? ""))];
      return (
        <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-0">
          <Command>
            <CommandInput
              className="min-h-0 border-0 bg-transparent px-0 shadow-none"
              placeholder={c.searchLabel ?? t("Rechercher")} aria-label={c.searchLabel ?? c.label} />
            <CommandList>
              <CommandEmpty>{t("Aucun résultat")}</CommandEmpty>
              {groups.map((g) => (
                <CommandGroup key={g} heading={g || undefined}>
                  {c.options!.filter((o) => (o.group ?? "") === g).map((o) => (
                    <CommandItem
                      key={o.value}
                      value={`${o.label} ${o.value} ${o.keywords ?? ""}`}
                      onSelect={() => {
                        if (c.multiple) return go(multiHref(c, o.value));
                        setOpen(null);
                        go(href({ [c.params[0]]: o.value }));
                      }}
                    >
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.label}</span>
                      {o.hint !== undefined && (
                        <span className="text-xs text-muted-foreground tabular-nums">{o.hint}</span>
                      )}
                      <CheckIcon aria-hidden="true" className={picked.includes(o.value) ? "text-foreground" : "invisible"} />
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      );
    }
    const keep = [...current.entries()].filter(([k]) => !c.params.includes(k) && k !== "page");
    return (
      <PopoverContent align="start" className="w-64">
        <Form
          method="get"
          action={pathname}
          replace
          preventScrollReset
          className="grid gap-3"
          onSubmit={(e) => {
            // Champs vides laissés hors de l'adresse.
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            setOpen(null);
            go(href(Object.fromEntries(c.params.map((k) => [k, String(data.get(k) ?? "").trim() || null]))));
          }}
        >
          {keep.map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          {c.fields}
          <Button type="submit" size="sm" className="justify-self-end">
            {t("Appliquer")}
          </Button>
        </Form>
      </PopoverContent>
    );
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {chips.map((c) => (
        <Popover key={c.label} open={open === c.label} onOpenChange={(o) => setOpen(o ? c.label : null)}>
          {c.value ? (
            // Puce appliquée : la valeur (un nom) se lit en entier et passe à la
            // ligne, jamais coupée par « … » (relecture 6, défaut 2).
            <span
              className={cn(
                // Anneau de focus sur la puce entière, à sa forme (relecture 7,
                // défaut 11).
                "inline-flex min-h-8 max-w-full min-w-0 items-center rounded-2xl border border-primary/40 bg-accent text-sm text-accent-foreground has-[[data-chip-trigger]:focus-visible]:ring-[3px] has-[[data-chip-trigger]:focus-visible]:ring-ring/50",
              )}
            >
              {c.toggle ? (
                <span className="pl-3 pr-1">{c.label}</span>
              ) : (
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    data-chip-trigger=""
                    className="h-auto min-h-8 min-w-0 shrink justify-start rounded-l-2xl rounded-r-none bg-transparent py-1 pr-2.5 pl-3 text-left font-normal whitespace-normal hover:bg-transparent focus-visible:ring-0"
                  >
                    <span className="min-w-0 break-words">
                      <span className="text-muted-foreground">{c.label} :</span> {c.value}
                    </span>
                  </Button>
                </PopoverTrigger>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="size-8 flex-none rounded-full"
                aria-label={t("Retirer le filtre {label}", { label: c.label })}
                title={t("Retirer le filtre {label}", { label: c.label })}
                onClick={() => go(clear(c))}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </span>
          ) : c.toggle ? (
            <Button
              variant="outline"
              size="sm"
              className={cn(chipRound, "border-dashed font-normal text-muted-foreground")}
              aria-pressed={false}
              onClick={() => go(multiHref(c, "1"))}
            >
              <PlusIcon aria-hidden="true" />
              {c.label}
            </Button>
          ) : (
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className={cn(chipRound, "border-dashed font-normal text-muted-foreground")}
              >
                <PlusIcon aria-hidden="true" />
                {c.label}
              </Button>
            </PopoverTrigger>
          )}
          {!c.toggle && panel(c)}
        </Popover>
      ))}
      {applied.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="h-8 text-muted-foreground"
          onClick={() => {
            const p = new URLSearchParams(search);
            for (const c of applied) for (const k of [...c.params, ...(c.clears ?? [])]) p.delete(k);
            for (const k of ["page", "apres"]) p.delete(k);
            const q = p.toString();
            go(q ? `${pathname}?${q}` : pathname);
          }}
        >
          {t("Tout effacer")}
        </Button>
      )}
      {children}
    </div>
  );
}
