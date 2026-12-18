import { catalogueTitle } from "../domain/dimensions";
import { sized } from "./catalog/image";
import { useDebouncedValue } from "@mantine/hooks";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFetcher, useLocation, useNavigate, useSubmit } from "react-router";
import { XIcon } from "lucide-react";
import { catalogueLinks, QUOTE_PARAM } from "../domain/add-target";
import { fold, literalFold, paletteTerm } from "../domain/search-fold";
import { useT } from "../i18n/react";
import type { SearchResult } from "../routes/app.recherche";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "./ui/dialog";
import { Kbd } from "./ui/kbd";
import type { Sources } from "./CommandPalette";
import type { MutableRefObject } from "react";

export default function PaletteDialog({ quote, pages, admin, canQuote, shortcut, close, opener }: Sources & {
  shortcut: string;
  close: () => void;
  opener: MutableRefObject<HTMLElement | null>;
}) {
  const { t } = useT();

  // Le champ reçoit le focus avant que Radix ne transfère Échap du tiroir
  // à la palette. Intercepter la touche avant la capture sur document.
  useLayoutEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;

      if (!(event.target instanceof Element) || !event.target.closest("[data-search-palette]")) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };

    window.addEventListener("keydown", escape, true);

    return () => window.removeEventListener("keydown", escape, true);
  }, [close]);

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        data-search-palette=""
        showCloseButton={false}
        aria-describedby={undefined}
        overlayClassName="command-scrim bg-(--command-scrim)"
        className="top-[min(var(--espace-32),var(--espace-12dvh))] translate-y-0 gap-0 overflow-hidden rounded-xl border-0 p-0 shadow-xl sm:max-w-153 data-[state=open]:animate-none data-[state=closed]:animate-none"
        onEscapeKeyDown={(e) => e.stopPropagation()}
        onCloseAutoFocus={(event) => {
          const previous = opener.current;
          opener.current = null;

          if (!previous?.isConnected || previous === document.body) return;
          event.preventDefault();
          previous.focus({ preventScroll: true });
        }}
      >
        <DialogTitle className="sr-only">{t("Rechercher")}</DialogTitle>
        <PaletteSearch quote={quote} pages={pages} admin={admin} canQuote={canQuote} shortcut={shortcut} close={close} />
      </DialogContent>
    </Dialog>
  );
}

function PaletteSearch({
  quote,
  shortcut,
  pages,
  admin,
  canQuote,
  close,
}: Sources & { shortcut: string; close: () => void }) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const term = paletteTerm(query);
  const enterFor = useRef<string | null>(null);
  const location = useLocation();

  const target = location.pathname.match(/^\/app\/quotes\/(\d+)(?:\/|$)/)?.[1]
    ?? new URLSearchParams(location.search).get(QUOTE_PARAM);

  const keepQuote = catalogueLinks(target ?? quote ?? null);
  const navigate = useNavigate();
  const submit = useSubmit();
  const { load, data } = useFetcher<SearchResult>();
  const remote = term.length >= 2;
  const found = remote && data?.term === term ? data : undefined;

  const [debounced] = useDebouncedValue(term, 200);
  useEffect(() => {
    if (debounced.length >= 2 && term === debounced)
      void load(`/app/recherche?q=${encodeURIComponent(debounced)}`);
  }, [term, debounced, load]);

  const words = (fold(term) || literalFold(term)).split(" ");

  const match = (text: string) => {
    const value = fold(text);

    return words.every((word) => value.includes(word));
  };

  const create = !admin && canQuote && match(`${t("Nouveau devis")} nouveau devis creer projet`);
  const seen = new Set<string>();

  const links = pages.filter(({ label, words, to }) => {
    if (seen.has(to) || !match(`${label} ${words ?? ""}`)) return false;
    seen.add(to);

    return true;
  });

  const busy = remote && !found;
  const quotes = found?.quotes ?? [];
  const customers = found?.customers ?? [];
  const products = admin ? [] : found?.products ?? [];
  // Laisser les devis et les clients prendre la priorité au clavier.
  const adminSearch = admin && term.length > 0 && !busy;
  const empty = !adminSearch && !create && !links.length && !quotes.length && !customers.length && !products.length;
  const catalogue = !admin && (products.length > 0 || (found && !quotes.length && !customers.length));

  const quotePath = (id: number) => `/app/quotes/${id}`;
  const customerPath = (name: string) => `/app/devis?q=${encodeURIComponent(name)}`;

  const productPath = (p: SearchResult["products"][number]) =>
    keepQuote(`/app/catalogue/${p.numericId}${p.variantNumericId ? `?variante=${p.variantNumericId}` : ""}`);

  const go = (to: string) => {
    close();
    void navigate(to);
  };

  // Entrée pendant la frappe attend la bonne réponse. La recherche dans le
  // catalogue reste un choix explicite quand rien ne correspond.
  useEffect(() => {
    if (!found || enterFor.current !== term) return;
    enterFor.current = null;

    if (quotes.length) go(quotePath(quotes[0].id));
    else if (customers.length) go(customerPath(customers[0]));
    else if (products.length) go(productPath(products[0]));
  }, [term, found]);

  return (
    <Command
      shouldFilter={false}
      vimBindings={false}
      label={t("Rechercher")}
      loop
      className="h-(--taille-560) max-h-(--taille-76dvh) min-w-0"
    >
      <div className="flex shrink-0 items-center border-b border-border">
        <CommandInput
          placeholder={admin ? t("Page, devis, client, accès, facture…") : t("Page, devis, client, produit…")}
          value={query}
          onValueChange={(value) => {
            enterFor.current = null;
            setQuery(value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && busy && empty) {
              e.preventDefault();
              enterFor.current = term;
            }
          }}
          maxLength={100}
        />
        <DialogClose
          aria-label={t("Fermer")}
          aria-keyshortcuts="Escape"
          onKeyDown={(e) => {
            // Le raccourci Entrée de la liste ne doit pas intercepter le bouton.
            if (e.key === "Enter") e.stopPropagation();
          }}
          className="flex size-11 shrink-0 items-center justify-center bg-transparent p-0 text-muted-foreground"
        >
          <XIcon className="size-4" aria-hidden="true" />
        </DialogClose>
      </div>
      <CommandList key={term} label={t("Résultats")} aria-busy={busy} className="min-h-0 grow max-h-(--taille-560) overscroll-contain p-1.75">
        {create && (
          <CommandGroup heading={t("Actions")}>
            <CommandItem
              value="new-quote"
              onSelect={() => {
                close();
                void submit(null, { method: "post", action: "/app?index" });
              }}
            >
              {t("Nouveau devis")}
            </CommandItem>
          </CommandGroup>
        )}
        {links.length > 0 && (
          <CommandGroup heading={t("Pages")}>
            {links.map(({ to, label }) => (
              <CommandItem key={to} value={`page-${to}`} onSelect={() => go(to.startsWith("/app/catalogue") ? keepQuote(to) : to)}>
                {label}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {quotes.length > 0 && (
          <CommandGroup heading={t("Devis")}>
            {quotes.map((q) => (
              <CommandItem key={q.id} value={`quote-${q.id}`} onSelect={() => go(quotePath(q.id))}>
                <ResultText
                  label={q.title || t("Sans titre")}
                  hint={[q.number, q.customer, q.owner].filter(Boolean).join(" · ")}
                />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {customers.length > 0 && (
          <CommandGroup heading={t("Clients")}>
            {customers.map((name) => (
              <CommandItem key={name} value={`customer-${name}`} onSelect={() => go(customerPath(name))}>
                <ResultText label={name} hint={t("Ses devis")} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {adminSearch && (
          <CommandGroup heading={t("Actions")}>
            <CommandItem value="access-search" onSelect={() => go(`/app/utilisateurs?q=${encodeURIComponent(term)}`)}>
              <span className="max-w-(--mesure) wrap-anywhere">{t("Chercher « {q} » dans les accès", { q: term })}</span>
            </CommandItem>
            <CommandItem value="invoice-search" onSelect={() => go(`/app/a-facturer?q=${encodeURIComponent(term)}`)}>
              <span className="max-w-(--mesure) wrap-anywhere">{t("Chercher « {q} » dans les factures", { q: term })}</span>
            </CommandItem>
          </CommandGroup>
        )}
        {catalogue && (
          <CommandGroup heading={t("Produits")}>
            {products.map((p) => {
              const { name, size } = catalogueTitle(p.title);

              return (
              <CommandItem key={p.numericId} value={`product-${p.numericId}`} onSelect={() => go(productPath(p))}>
                {p.image && <img loading="lazy" src={sized(p.image, 100)} className="size-12 shrink-0 rounded-md object-contain" alt="" />}
                <span className="min-w-0">
                  <span className="block line-clamp-2" title={name}>{name}</span>
                  <span className="block text-xs text-muted-foreground">{[size, p.vendor, p.variantTitle].filter(Boolean).join(" · ")}</span>
                </span>
              </CommandItem>
              );
            })}
            <CommandItem value="catalogue-search" onSelect={() => go(keepQuote(`/app/catalogue?q=${encodeURIComponent(term)}`))}>
              {t("Chercher « {q} » dans le catalogue", { q: term })}
            </CommandItem>
          </CommandGroup>
        )}
        {(busy || empty) && (
          <div role="status" className="break-words px-2 py-4 text-center text-sm text-muted-foreground">
            {busy ? t("Recherche en cours") : t("Aucun résultat pour « {q} »", { q: term })}
          </div>
        )}
      </CommandList>
      <div className="hidden shrink-0 items-center h-11 gap-4 border-t border-border px-4 text-xs text-muted-foreground sm:pointer-fine:flex">
        <Shortcut keys="↑↓" label={t("Choisir")} />
        <Shortcut keys="↵" label={t("Ouvrir{el}", { el: "" })} />
        <Shortcut keys={shortcut} label={t("Fermer")} />
      </div>
    </Command>
  );
}

function Shortcut({ keys, label }: { keys: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <Kbd className="min-w-6 px-1.5">{keys}</Kbd>
      {label.toLocaleLowerCase()}
    </span>
  );
}

function ResultText({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="min-w-0">
      <span className="block max-w-(--mesure) wrap-anywhere">{label}</span>
      {hint && <span className="block max-w-(--mesure) wrap-anywhere text-xs text-muted-foreground">{hint}</span>}
    </span>
  );
}
