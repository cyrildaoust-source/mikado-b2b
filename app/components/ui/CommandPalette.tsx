/**
 * Palette Cmd+K / Ctrl+K (audit, constat 18), pour tout compte connecté :
 * actions, pages du menu, devis par n°, titre ou client (app/routes/app.recherche.tsx),
 * architectes pour l'équipe. Montée une fois dans app/routes/app.tsx ;
 * `openPalette()` l'ouvre d'ailleurs (bouton « Rechercher » de la barre).
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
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

type Page = { to: string; label: string; hint?: string };

export type PaletteAccess = {
  admin: boolean;
  canQuote: boolean;
  showroom: boolean;
};

/** Pages du menu, dans l'ordre de la barre latérale. */
export function palettePages(
  a: PaletteAccess,
  t: (s: string) => string,
): Page[] {
  const pages: (Page | false)[] = [
    { to: "/app", label: t("Accueil") },
    { to: "/app/devis", label: a.admin ? t("Devis") : t("Mes devis") },
    a.canQuote && { to: "/app/carnets", label: t("Carnets") },
    a.canQuote && a.showroom && { to: "/app/showroom", label: t("Showroom") },
    a.admin && { to: "/app/commandes", label: t("Commandes") },
    a.admin && { to: "/app/a-facturer", label: t("À facturer") },
    (a.canQuote || a.admin) && { to: "/app/catalogue", label: t("Catalogue") },
    { to: "/app/marques", label: t("Marques") },
    a.canQuote && { to: "/app/selection", label: t("Sélection") },
    (a.canQuote || a.admin) && {
      to: "/app/echantillons",
      label: t("Échantillons"),
    },
    a.admin && { to: "/app/matieres", label: t("Matières") },
    (a.canQuote || a.admin) && {
      to: "/app/catalogue?rayon=pieces",
      label: t("Pièces détachées"),
    },
    a.admin && a.showroom && { to: "/app/showroom", label: t("Visites") },
    a.admin && { to: "/app/activite", label: t("Activité") },
    a.admin && { to: "/app/utilisateurs", label: t("Accès") },
    { to: "/app/parrainage", label: t("Parrainage") },
    !a.admin && { to: "/app/compte", label: t("Mon compte") },
  ];
  return pages.filter((p): p is Page => Boolean(p));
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
  }[];
  architects: { id: number; name: string; email: string; active: boolean }[];
};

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
    const onOpen = () => setOpen(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  // Devis et architectes : lus au serveur après une courte pause de frappe.
  const term = query.trim();
  useEffect(() => {
    if (!open || !term) return;
    const id = setTimeout(
      () => search.load(`/app/recherche?q=${encodeURIComponent(term)}`),
      150,
    );
    return () => clearTimeout(id);
    // search.load change à chaque rendu : seule la saisie relance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, open]);

  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };
  const pages = useMemo(
    () => palettePages(access, t),
    [access.admin, access.canQuote, access.showroom, t],
  );
  const matches = (label: string) => !term || fold(label).includes(fold(term));
  const shownPages = pages.filter((p) => matches(p.label));
  const actions = [
    access.canQuote && {
      id: "new",
      label: t("Nouveau devis"),
      run: () => {
        setOpen(false);
        void submit(null, { method: "post", action: "/app?index" });
      },
    },
    access.admin && {
      id: "invite",
      label: t("Inviter un architecte"),
      run: () => go("/app/utilisateurs?inviter=1"),
    },
    canUndo && {
      id: "undo",
      label: t("Annuler la dernière action"),
      keys: `${mod}Z`,
      run: () => {
        setOpen(false);
        undoLast();
      },
    },
  ].filter(
    (a): a is { id: string; label: string; keys?: string; run: () => void } =>
      Boolean(a) && matches((a as { label: string }).label),
  );
  const found = term ? search.data : null;
  const quotes = found?.quotes ?? [];
  const architects = found?.architects ?? [];
  const loading = Boolean(term) && search.state !== "idle";
  // Résultats renouvelés : la première ligne redevient la ligne choisie
  // (cmdk ne la recalcule pas quand il ne filtre pas lui-même).
  const order = term
    ? [
        ...quotes.map((q) => `devis-${q.id}`),
        ...architects.map((a) => `archi-${a.id}`),
        ...actions.map((a) => `action-${a.id}`),
        ...shownPages.map((p) => `page-${pages.indexOf(p)}`),
      ]
    : [
        ...actions.map((a) => `action-${a.id}`),
        ...shownPages.map((p) => `page-${pages.indexOf(p)}`),
      ];
  const first = order[0] ?? "";
  const [selected, setSelected] = useState("");
  useEffect(() => setSelected(first), [first, open]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="overflow-hidden p-0" showCloseButton={false}>
        <DialogTitle className="visually-hidden">{t("Rechercher")}</DialogTitle>
        <DialogDescription className="visually-hidden">
          {t("Pages, devis et actions")}
        </DialogDescription>
        <Command
          shouldFilter={false}
          loop
          label={t("Rechercher")}
          value={selected}
          onValueChange={setSelected}
        >
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={
              access.admin
                ? t("Devis, client, architecte, page…")
                : t("Devis, client, page…")
            }
          />
          <CommandList>
            <CommandEmpty>
              {loading ? t("Recherche…") : t("Aucun résultat.")}
            </CommandEmpty>
            {/* Une recherche tapée : ses devis et architectes en tête. */}
            {term ? (
              <>
                {quotes.length > 0 && (
                  <CommandGroup heading={t("Devis")}>
                    {quotes.map((q) => (
                      <CommandItem
                        key={q.id}
                        value={`devis-${q.id}`}
                        onSelect={() => go(`/app/quotes/${q.id}`)}
                      >
                        <span className="flex min-w-0 flex-col [&_small]:truncate [&_small]:text-xs [&_small]:text-muted-foreground">
                          {q.title || t("Sans titre")}
                          <small>
                            {[q.number, q.customer, q.owner]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {architects.length > 0 && (
                  <CommandGroup heading={t("Architectes")}>
                    {architects.map((a) => (
                      <CommandItem
                        key={a.id}
                        value={`archi-${a.id}`}
                        onSelect={() => go(`/app/activite/${a.id}`)}
                      >
                        <span className="flex min-w-0 flex-col [&_small]:truncate [&_small]:text-xs [&_small]:text-muted-foreground">
                          {a.name}
                          <small>
                            {a.email}
                            {a.active ? "" : ` · ${t("accès retiré")}`}
                          </small>
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {actions.length > 0 && (
                  <CommandGroup heading={t("Actions")}>
                    {actions.map((a) => (
                      <CommandItem
                        key={a.id}
                        value={`action-${a.id}`}
                        onSelect={a.run}
                      >
                        <span className="flex min-w-0 flex-col [&_small]:truncate [&_small]:text-xs [&_small]:text-muted-foreground">{a.label}</span>
                        {a.keys && <CommandShortcut>{a.keys}</CommandShortcut>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {shownPages.length > 0 && (
                  <CommandGroup heading={t("Navigation")}>
                    {shownPages.map((p) => (
                      <CommandItem
                        key={p.to + p.label}
                        value={`page-${pages.indexOf(p)}`}
                        onSelect={() => go(p.to)}
                      >
                        <span className="flex min-w-0 flex-col [&_small]:truncate [&_small]:text-xs [&_small]:text-muted-foreground">{p.label}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
              </>
            ) : (
              <>
                {actions.length > 0 && (
                  <CommandGroup heading={t("Actions")}>
                    {actions.map((a) => (
                      <CommandItem
                        key={a.id}
                        value={`action-${a.id}`}
                        onSelect={a.run}
                      >
                        <span className="flex min-w-0 flex-col [&_small]:truncate [&_small]:text-xs [&_small]:text-muted-foreground">{a.label}</span>
                        {a.keys && <CommandShortcut>{a.keys}</CommandShortcut>}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {shownPages.length > 0 && (
                  <CommandGroup heading={t("Navigation")}>
                    {shownPages.map((p) => (
                      <CommandItem
                        key={p.to + p.label}
                        value={`page-${pages.indexOf(p)}`}
                        onSelect={() => go(p.to)}
                      >
                        <span className="flex min-w-0 flex-col [&_small]:truncate [&_small]:text-xs [&_small]:text-muted-foreground">{p.label}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
              </>
            )}
          </CommandList>
          <footer className="flex flex-wrap gap-3 border-t px-3 py-2 text-xs text-muted-foreground pointer-coarse:hidden">
            <span>
              <CommandShortcut>↑↓</CommandShortcut> {t("choisir")}
            </span>
            <span>
              <CommandShortcut>↵</CommandShortcut> {t("ouvrir")}
            </span>
            <span>
              <CommandShortcut>{mod}K</CommandShortcut> {t("fermer")}
            </span>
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
      className={["ui-palette-open flex h-9 w-full items-center gap-2 rounded-md border bg-background px-2 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none", className].filter(Boolean).join(" ")}
      onClick={openPalette}
      aria-keyshortcuts="Meta+K Control+K"
      title={`${t("Rechercher")} (${mod}K)`}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0 fill-none stroke-current">
        <circle cx="7" cy="7" r="4.5" />
        <path d="m10.5 10.5 3.5 3.5" />
      </svg>
      <span className="nav-label">{t("Rechercher")}</span>
      <Kbd className="nav-label ml-auto">{mod}K</Kbd>
    </button>
  );
}
