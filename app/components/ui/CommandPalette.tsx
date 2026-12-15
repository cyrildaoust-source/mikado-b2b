/**
 * Palette Cmd+K / Ctrl+K (audit, constat 18), pour tout compte connecté :
 * actions, pages du menu, devis par n°, titre ou client (app/routes/app.recherche.tsx),
 * architectes pour l'équipe. Montée une fois dans app/routes/app.tsx ;
 * `openPalette()` l'ouvre d'ailleurs (bouton « Rechercher » de la barre).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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
import { navPages, type NavAccess } from "../shell/sections";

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

type Page = { to: string; label: string; section?: string; keys?: string };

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
    // Hors d'un champ : N crée un devis, G puis une lettre ouvre une page.
    let g = 0;
    const onGo = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role=dialog], [role=menu]")) return;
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
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const accessRef = useRef(access);
  accessRef.current = access;
  const matches = (label: string) => !term || fold(label).includes(fold(term));
  const shownPages = pages.filter((p) => matches(p.label) || (!!p.section && matches(p.section)));
  const actions = [
    access.canQuote && {
      id: "new",
      label: t("Nouveau devis"),
      keys: "N",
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
          className="**:data-[slot=command-input-wrapper]:h-12 **:data-[slot=command-input-wrapper]:px-4 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group]]:px-2 [&_[cmdk-item]]:h-9"
          shouldFilter={false}
          loop
          label={t("Rechercher")}
          value={selected}
          onValueChange={setSelected}
        >
          {/* Champ natif de la palette : sans cadre ni anneau, la loupe dedans. */}
          <CommandInput
            className="h-12 min-h-0 border-0 bg-transparent p-0 shadow-none focus:border-0 focus:shadow-none focus:outline-none focus-visible:ring-0"
            value={query}
            onValueChange={setQuery}
            placeholder={
              access.admin
                ? t("Devis, client, architecte, page…")
                : t("Devis, client, page…")
            }
          />
          <CommandList className="max-h-[min(28rem,60svh)]">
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
                        <span className="truncate">{p.label}</span>
                        {p.section && (
                          <span className="truncate text-muted-foreground">— {p.section}</span>
                        )}
                        {p.keys && <CommandShortcut>{p.keys}</CommandShortcut>}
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
                        <span className="truncate">{p.label}</span>
                        {p.section && (
                          <span className="truncate text-muted-foreground">— {p.section}</span>
                        )}
                        {p.keys && <CommandShortcut>{p.keys}</CommandShortcut>}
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
              <CommandShortcut>{t("Échap")}</CommandShortcut> {t("fermer")}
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
